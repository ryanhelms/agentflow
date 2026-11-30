# The AI sessions page

The AI sessions page (`#ai`) shows this repository's ACP sessions as they run. On it you
answer what an agent asks and cancel a session. It starts no session, except a draft: the
**Draft with AI** panel at its top is the [draft view](ai-draft.md). The contract is in
the [ADR](../../knowledge/engineering/decisions/event-driven-platform.md), section
"Phase 7": "AI projection" gives the state, "AI panel" the page, and "who may start a
session and who may answer" the rules. The page follows
[live stream patterns](live-stream.md) for everything it shows.

| File | Holds |
| --- | --- |
| `static/ai-panel.js` | the page: the state reader, the session list, the selected session, the permission cards, the two requests |
| `static/index.html` | the rail entry, `#page-ai` and the script tag |
| `static/app.js` | creates the page, subscribes to `*/*/ai.session.**` and feeds the page the `ai` state |
| `static/style.css` | every rule of the page (`ai-`), tokens only, and the rail entry's icon |

## Everything shown comes from the stream

Every value is the repository's `ai` state on the event stream (`AIState` in
`internal/webui/projection_ai_state.go`). Nothing polls and the page has no refresh
button. The page sends two requests, and neither answer carries session data:

| Request | When | Body |
| --- | --- | --- |
| `POST api/ai/respond` | **Allow once** or **Reject** on a permission card | `{"session", "ask", "decision": "allow" or "reject", "fingerprint"}` |
| `POST api/ai/cancel` | **Cancel the session**, after the second question | `{"session"}` |

The result of both arrives as a new state. Apart from the draft view, the page has no form,
no input and no button that starts a session (owner decision 10): the panel **Start a session in a terminal**
shows `agentflow ai run --harness HARNESS "PROMPT"` to copy.

## Agent text is never trusted

A session's messages, thoughts, tool call titles, option names, paths, command lines,
diffs and terminal output come from a model that anything it read can steer. So:

- All of it is set with `textContent`. Nothing is read as HTML, and Markdown is shown as
  its source.
- No address becomes a link. A reader who wants to open one copies it.
- Control characters, invisible format characters, the characters that reorder text and
  spaces that are not the plain space are removed from one-line text and shown as `�` in
  text of several lines and in paths and commands. In what a request names, the session
  host has already written each one as `<U+XXXX>`, and the card draws that as a mark (see
  "Hidden characters show as marks").
- The page loads nothing an agent names: no image, no icon, no frame.
- Agentflow's own words (headings, labels, reasons, state names) never contain agent text.

The page runs under the console's content security policy. It uses no inline style and no
inline script.

## The session list

Sessions come newest first, at most 20. Each row is a button and shows the harness name,
the state tag, "Started by you" or "Started by an agent" with the time, the branch, the
worktree (`~/…`) and, in the warning tone, "2 requests wait for your answer".

The page chooses a session only when you have none: the first one that waits for an
answer, else the first one that still runs, else the newest. After that the choice is
yours: a live update never changes the session you are reading. The row of the selected
session has `aria-current="true"`. The rail entry carries the number of waiting requests,
with its sentence for screen readers.

The summary line reads "3 sessions · 1 running · 2 requests wait for your answer. You are
running 1 of at most 2 sessions on this computer."

## States

The tag's text carries the state; the tone and the mark's shape repeat it.

| State, code | Tag | Tone | Mark |
| --- | --- | --- | --- |
| `starting`, `initializing`, `creating` | Starting | `--info` | hollow circle, pulsing |
| `running` | Running | `--info` | hollow circle, pulsing |
| `waiting` | Waiting for you | `--warn` | half-filled circle |
| `idle` | Between turns | neutral | dashed circle, still |
| `cancelling` | Cancelling | `--warn` | half-filled circle |
| `ended`, `end_turn` | Finished | `--ok` | filled circle |
| `ended`, `cancelled` | Cancelled | neutral | hollow circle |
| `ended`, `max_tokens`, `max_turn_requests`, `limit_duration`, `limit_idle`, `limit_output` | Stopped | `--warn` | half-filled circle |
| `ended`, `refusal` | Refused | `--warn` | half-filled circle |
| `ended`, `unasked` | Stopped | `--bad` | filled square |
| `ended`, `launch`, `protocol`, `protocol_version`, `timeout`, `auth_required`, `exited`, `host_lost` | Failed | `--bad` | filled square |
| `ended`, a code this console does not know | Ended | neutral | hollow circle |

A sentence under the session's name says what the state means, for example "The harness
needs a sign-in. Sign in to it, then start the session again." An unknown code is shown as
"Reason code `<code>`." Add a row to `endings` in `ai-panel.js` when a lane adds a code.

## The selected session

From top to bottom:

| Part | Shows |
| --- | --- |
| Head | the harness name, the state tag and the state's sentence |
| Requests | the permission cards, while requests wait (below) |
| Facts | who started it, the limits of a session an agent started, the worktree and the branch. **Session details** holds the ID, the harness ID, the home folder and the times |
| **Cancel session** | while the session can be cancelled (below) |
| Prompt | the prompt as text, in a box that scrolls |
| The agent's plan | each entry with **Not started**, **In progress** or **Done** and its mark; "2 of 4 done" |
| What the agent did | the stream of items (below) |
| Commands Agentflow ran for the agent | terminals no tool call shows: the command line in full, the result and the output |
| Changed files | once the session ended: the files that differed from the last commit, and a sentence that a harness can change files without telling Agentflow |
| Totals | context tokens, the cost "reported by the harness. Agentflow does not check it.", tool calls, and requests asked, allowed and rejected |

The requests sit above everything that grows, so new output never moves them.

## Turns, the queue and the ceiling

A session can run more than one prompt turn (phase 10A, ADR "Phase 10A follow-up
turns"). The page shows only what `AISession.turns`, `AISession.queued`, the state `idle`,
the session's items and `AIDraft.turn` and `AIDraft.route` carry.

| Case | The page shows |
| --- | --- |
| `idle` | the tag **Between turns** and "The last turn ended. The harness stays open for another turn, then the session ends." With turns queued: "The queued turn starts next." It does not say how long the session stays open: `ai.sessions.stay` is not in the state |
| `running`, `turns` over 1 | "The agent is working on turn 3." |
| `turns` over 1, or `queued` | **Turns** among the facts and a line on the row: "3 turns so far · 1 queued" ("3 turns" once the session ended) |
| A queued turn and **Cancel session** | the question adds "The queued turn is dropped and never runs." |
| The summary | sessions between turns are counted apart: "2 sessions · 1 running · 1 between turns." |

**Each turn's start is a heading in the stream.** Every `prompt` item after the first is a
turn's start: an `h4` "Turn 2 started" with a rule above it, and a closed **What turn 2 was
asked** that holds the prompt as text. When a session has more than one turn, "Turn 1
started" heads the stream too and points to **Prompt**. Items carry no turn number, so
turns are counted in order. When older items are no longer kept (`truncated`), the count
could be wrong, so the heading reads "A new turn started" with no number.

**The ceiling.** Facts say what asks first:

| Session | **Limits** says |
| --- | --- |
| an agent started it | "An agent started this session. Everything except reading inside the worktree asks you first." (unchanged) |
| a person started it, `ceiling` empty, live or more than one turn | "Your allow rules apply to every turn of this session. Work routed here can carry text others wrote, such as a diff or review comments, and that text can make it write without asking." |
| a person started it, `ceiling` `confirm`, the raise note kept | "From turn 4 on, everything except reading inside the worktree asks you first. That turn came from someone other than you." |
| a person started it, `ceiling` `confirm`, no raise note | "Everything except reading inside the worktree asks you first." (a session Agentflow started for routed work, or a raise whose note is no longer kept) |

The session host writes the raise as an `info` item, just before that turn's prompt. The page
draws it as **Asks you first** in the warning tone, so it sits right above the turn that
raised it. The turn number comes from the note's own words ("Turn 4 came from someone
other than…"), which only Agentflow writes. If the wording changes, the note shows as an
ordinary note and the facts leave the number out.

**Routed draft turns.** A routed draft is listed under `drafts` with its session's ID and
`turn` once its draft is written. The turn's heading then adds "Agentflow routed draft work
here. The draft this turn wrote is under Draft with AI." When a person started the session
and the turn ran before any raise, it also says, in the warning tone: "This turn ran under
your allow rules. Its data was written by others and could make it write without asking."
Before the draft is written, nothing in the state says a turn carries routed work, so the
page cannot mark it.

**Where a draft ran.** The draft view shows a box **Where this draft ran** above the
candidates, from `AIDraft.route`:

| Fact | Shows |
| --- | --- |
| Where it ran | `draft`: "A fresh draft session"; `session`: "A turn of this worktree's session"; `new`: "A new session in this worktree"; anything else: "A place this console does not know" |
| What that means | the route's `reason` (Agentflow's words), or the page's own sentence when there is none. For `session` always the page's own sentence: the route's reason says "running", which stops being true when the session ends |
| Turn | "Turn 3 of the session", for a turn's draft |
| Data went to, Asks you first now | for `session` and `new`: the harness, and "Every write and command." (`confirm`, and always for `new`) or "Anything your allow rules do not allow." |
| **Show the session** | a button that selects the session and moves focus to its name, when the session is listed |

For `session` with a session a person started, the box warns about their allow rules.
`route.ceiling` is the session's ceiling now, not the one the turn ran under, so the page
compares the draft's turn with the turn whose note raised the ceiling:

| Ceiling now | The box says |
| --- | --- |
| not `confirm` | "This session uses your allow rules. The data in this request was written by others and can make it write without asking." |
| `confirm`, raised after this turn | "This turn ran under your allow rules, before the session began to ask first. …" |
| `confirm`, raise note not kept | "This turn may have run under your allow rules. …" |
| `confirm`, raised at or before this turn | no warning |

Under R30 a person-started session's ceiling is never raised today (only a person may queue
on it), so the last three rows cover a rule change. A draft from a daemon before phase 10A has no route and reads as a fresh draft
session.

**Before Send.** Lane 10A.2's `POST api/ai/draft` answer adds `route` and `warning`. The
confirm step then shows a box **Where this draft would run** right above **Send**: "Where
it will run", "Data goes to" (the manifest's harness), "Asks you first" (nothing for a draft
session; "Every write and command." for `new` or a `confirm` ceiling; otherwise "Anything
your allow rules do not allow."), the reason, and `warning` as Agentflow wrote it. **Send**
is `aria-describedby` the title, that box and the status line. The route and the warning are
announced once, with the list. For `session` the box adds "It waits for the session's
current turn, so the draft can take as long as that turn. Cancel draft cannot stop it: only
Cancel session on that session does." The console's answer to a queued turn is `202 {}`, so
after **Send** the page says the turn is queued and that its draft appears when the turn
ends; it waits up to an hour for it, not two minutes, and does not say "has not shown up
yet". If the session ends before the turn runs, no draft appears: the session's own row
shows how it ended. An older console sends no route, and the step looks as before.

**A route that starts a session.** For `new` the answer also carries `start`, the new
session's plan (phase 10B). The box then shows **The session that Send starts**: the
changed control files with their warning first, then the program, its arguments, the home
folder, the variable names, the sign-in variables, the MCP server and every other field of
the plan. The step's lead says that Send starts a session, not only a draft. Without
`start`, or when the page cannot show the plan as it is, the step offers no **Send** and
names `agentflow ai draft`. The parts and the wording are in "A draft that starts a
session" of [ai-draft.md](ai-draft.md).

A turn's draft carries its session's starter and start time, not its own. So its row reads
"Written by turn 3 of a session", its facts say **Session started by**, and it has no
**Started**, **Ended** or **Cancel draft** (a cancel would stop the whole session). **What
this draft sent** points to the turn's prompt in the session's stream, because a turn's
draft has no manifest. Drafts are told apart by session and turn, so two turns of one
session are two rows.

**Announced**, one sentence per session and update: "Session Claude Agent: turn 3 started"
in place of the change back to running, "between turns", "2 turns queued" when the queue
grows, and "everything except reading now asks you first" when the ceiling rises. A turn's
draft is announced once, when it appears: "Commit message draft from turn 3: ready to read,
1 candidate."

There is still no box to type a prompt in. A follow-up turn is queued from a terminal with
`agentflow ai send`.

## Permission cards

A card is the one place where a person allows something only a person may allow, so it is
built to be read before it is answered. There are two kinds, and they are worded
differently on purpose.

**Agentflow does it** (`fs_read`, `fs_write`, `terminal`). Agentflow resolved the request
itself, and performs it itself if you allow it.

| Part, top to bottom | Shows | Whose words |
| --- | --- | --- |
| Heading | "Write a file", "Read a file" or "Run a command" | Agentflow's |
| **Written by the agent. Agentflow did not check this text.** | the agent's title | the agent's |
| **What Agentflow checked** | the command line; **the program it starts**; the file, and **where it leads when it is a link**; **the change a write would make**; the folder it runs in; **every variable it sets, with its whole value**; the worktree; why it asks | Agentflow's |
| Effect | "If you allow it, Agentflow writes this file itself, in the session's worktree." | Agentflow's |
| Time, buttons, status | "Answer within 4 min 05 s. After that, Agentflow rejects it.", **Reject** and **Allow once** | Agentflow's |

**The harness does it** (`permission`). The harness asks about one of its own tools.
Agentflow knows only what the agent says about it, so nothing on this card reads as a
finding.

| Part, top to bottom | Shows |
| --- | --- |
| Heading | "The agent asks to use one of its own tools" |
| Warning | "The harness does this itself, with its own tools. Agentflow passes your answer on and cannot check what happens then." |
| **What the agent says it will do. Agentflow cannot check it.** | "It says it will: fetch from the network", "On this file: …", the agent's title, and its names for its choices with each one's kind |
| About the request | the session's worktree, **Links Agentflow found** when a path the agent named is a link, and why it asks. The label "What Agentflow checked" is not used here |
| Time, buttons, status | as above |

### A write shows its change

An `fs_write` request carries `diff` (`path`, `old_text`, `new_text`, `cut`). The card shows
it inside **What Agentflow checked**, in a box that scrolls and takes focus: "4 lines put
in, 1 line taken out", then the lines, with `+` and `-` as text. **Allow once** needs the
whole change in view. A missing `old_text` is a new file and a missing `cut` is not cut;
`new_text` may be empty. **Allow once** is absent, and the card says why, when:

| Case | The card says |
| --- | --- |
| no `diff`, or a `diff` without `new_text` | "Agentflow did not send the change this would write, so it cannot be allowed here." |
| `cut`, reason `preview_too_large`, a side over 70,000 characters, or more than 4,000 lines to show | "The change is too large to show in full, so it cannot be allowed here." |
| the text has a character the page cannot show as it is | "The change has characters this page cannot show as they are (marked �), …" |
| `diff.path` is not the request's one path | "This console cannot show the whole request as it is, …" |

### A command shows what it starts and what it sets

A `terminal` request carries `program` (a string) and `env` (a list of `{"name", "value"}`),
both from the session host (`AIAsk` in `projection_ai_state.go`).

- **Program it starts** is `program`: the file the command's first word resolved to, for
  example `/usr/local/go/bin/go` or `~/…/tools/git`. It sits right under the command,
  because the same word can start different files.
- **Sets variables** lists every entry of `env`: "`GIT_EXTERNAL_DIFF` is set to:" and the
  value in a box, in full. The card says "Set by the harness, for this command. Agentflow
  passes each value on as it is, and a value can change what the command runs." An empty
  value reads "is set to nothing (an empty value)."
- A value never ends in "…". One of more than 80 characters gives its length ("is set to
  this value of 3,006 characters:"). A value taller than 12rem scrolls in its box, which
  takes focus and is named "The value of `NAME`".
- **Allow once** is absent, and the card says why, when:

| Case | The card says |
| --- | --- |
| no `program` | "Agentflow did not say which program this command starts, so it cannot be allowed here." |
| a name in `env_names` has no entry in `env` | "Agentflow did not send the value of every variable this command sets, so it cannot be allowed here." The names still show, with "Agentflow did not send this value." |
| `env` is not a list, has more than 32 entries, an entry without a name or a text value, or a value over 36,864 characters | "This console cannot show the whole request as it is, …" |

### A link shows where it leads

`resolved_paths`, when present, has one entry for each of `paths`, in the same order: the
place the path leads to. Where the two differ, the path is a link, and the operation would
reach the other place. The card puts a box under that path, joined to it, with a thick
border in the warning tone: "**This path is a link. It leads to another place:**" and the
place. A path that leads to itself gets no box, so the box always means a difference.

On a request about the harness's own tool the path stays in the agent's box, because the
agent named it. Where it leads is Agentflow's finding, so it is under **About the request**
as **Links Agentflow found**, with the path repeated beside it.

A `resolved_paths` that is not a list, or does not have one entry for each path, means
the card cannot show the whole request: no **Allow once**.

### Hidden characters show as marks

The session host writes every character that hides or reorders text as `<U+XXXX>`
(`aisession.Visible`) in `paths`, `resolved_paths`, `line`, `cwd`, `program` and the `env`
names and values. The card draws each one as a mark: a small bordered box in the warning
tone, bold, with a wavy underline, that never breaks across lines. So `gnp<U+202E>txt.exe`
cannot be read as an ordinary name.

- The mark keeps its text, so a copy or a screen reader gets `<U+202E>` at its place. Its
  tooltip names it.
- Below the facts, above the buttons, a note names each one in words: "Look closely: this
  request has hidden or unusual characters. Each one is shown as a mark like `<U+202E>` at
  the place where it is. They are part of the real command, program, folder or value:
  U+202E (right-to-left override, changes the order text is read in), U+000A (line break)."
- Only a code from the unsafe set below is a mark. `<U+0041>` is the letter A, so it stays
  ordinary text.
- A marked request can be allowed: the character is in view. A character from the unsafe
  set that arrives as itself still shows as `�` and takes **Allow once** away.
- Limit: a file whose real name contains the ten characters `<U+202E>` looks the same as
  one with the hidden character. The card errs toward the warning.

### Why it asks

`reason` is shown in Agentflow's words. Add a row to `reasons` in `ai-panel.js` when a lane
adds one; an unknown reason shows as "Reason code `<code>`."

| `reason` | The card says |
| --- | --- |
| `unicode_name` | "The file name has characters that are not plain English letters, digits or signs. This computer can read such a name as another file's name, so only you can allow it." |
| `env` | "The command sets environment variables of its own. A value can change what runs, so no rule can allow it." |

The page has no words of its own for the code that denies one request (`changed`,
`rule:account:<name>` and the others): the state carries no such code, only the item's
text. A code the page does not know never breaks it: a session's ending code shows as
"Reason code `<code>`."

### Keeping the agent's words apart

- The agent's box is dashed and comes first; Agentflow's facts are in a solid box below
  it, next to the buttons, so the facts are the last thing read.
- The box's label is the stronger text: bold, in the full text colour. The quote is muted
  and in italics, in quotation marks. A quote of more than 140 characters shows two lines
  and **Show all**.
- The agent's title is one paragraph of at most 600 characters. It cannot add a heading, a
  button, a line break or a link, and it never appears in the heading or among the facts.
- Every emoji in the title or in an option name is written as "[emoji]", so none can pass
  for a status mark of the console. The box also sets `font-variant-emoji: text`.
- An option name such as "Yes, always allow" is shown with its kind, and the card says
  that Agentflow answers only with "allow once" or "reject", whatever a name says.

### Showing the whole request

- A path or a command line wraps, keeps its spaces and never scrolls sideways or ends in
  "…", because the hidden part could be the part that matters. It wraps with
  `overflow-wrap: anywhere`.
- A command of more than 80 characters reads "Command, 137 characters". **Program it
  starts** follows it.
- The host cuts a path, a folder or a program at 4,096 bytes and a variable's name at 256,
  without a sign. A value within 4 bytes of that limit may have lost its end, so the card
  has no **Allow once**.
- Unsafe characters are: control and format characters (the text-reordering controls,
  zero-width characters, the soft hyphen, tags), line separators, private-use characters,
  variation selectors, the fillers that draw nothing, and every space that is not the plain
  space. When a path, a command, a folder or a variable name has one, or is too long, the
  card shows it with `�` in its place, has no **Allow once**, and says why.
- Letters outside plain ASCII are allowed, because real paths have them. The card points
  each one out: "Look closely: the path has characters that are not plain English letters,
  digits or signs, and some look like other letters: с (U+0441)."
- **Allow once** is also absent when `can_allow` is false ("the agent offered no 'allow
  once' choice"), when the kind is one this console does not know, and when the request
  arrived without its fingerprint.

### No answer by accident

- **Reject** and **Allow once** have the same weight (both are secondary buttons) and sit
  at opposite ends of the card. At narrow widths they stack, **Reject** first, 48px apart.
- **A button answers only when it has stood still for 1.2 s.** The page reads where each
  card's buttons are once a frame while a card is on screen, and again at the click. A
  button that appeared or moved in the last 1.2 s, for any reason (a card above went away,
  a session joined the list, a note appeared, the window changed size), does not answer:
  it has `aria-disabled`, stays in the tab order, and says "The buttons just appeared or
  moved. Read the request, then answer."
- The page keeps what it can from moving: the stream note above the sessions has its room
  reserved, each card's status line keeps its room when empty, new cards go below the ones
  already there, and the requests sit above everything that grows.
- Focus never moves to a card by itself. A button's name is short ("Allow once"); the
  card's heading and status line describe it (`aria-describedby`).
- After a click both buttons wait and the card reads "Allow once sent. Waiting for the
  session to confirm." The card goes away when the state no longer lists the request. If
  the session has not confirmed after 10 s: "The session has not confirmed your answer yet.
  Your first answer may still count. You can answer again." If the console refuses the
  answer, its message shows as text and the buttons work again.
- A request whose time ran out cannot be answered: "The time to answer ran out. Agentflow
  rejects the request."
- While live updates are offline, a warning sits above the buttons: "Live updates are
  offline, so this request may already be answered or out of time."
- The answer carries the request's fingerprint, so the console refuses an answer to a
  request that changed.

The countdown follows "Countdowns" in `live-stream.md`: one timer, once a second, only
while a card counts and the page is open. The last minute shows in the warning tone. The
clock is announced twice: "One minute left to answer: write a file." and "The time to
answer ran out: write a file."

## Cancel

**Cancel session** opens a question in place: "Cancel this session? The agent stops, and
requests that wait for you are rejected. Files it already changed stay as they are."
Focus lands on **Keep it running**. **Cancel the session** sends the request and the line
reads "Cancel sent. The session stops within a few seconds." The button is not shown once
the session is cancelling or has ended.

## What the agent did

The stream draws the session's items, oldest first, in a box that scrolls by itself.

| Item | Shows |
| --- | --- |
| `message` | the text, with its line breaks. Pieces in a row are one text, because an agent sends a message in pieces |
| `thought` | a closed `<details>` named **Thought** |
| `tool` | one card per tool call, at its first item; later items update the card |
| `plan` | "Plan: The plan changed." The plan itself is in its own part |
| `ask`, `answer`, `terminal`, `file`, `mode`, `info` | a label and the item's text |
| `unasked`, `limit` | the same, in the warning or the error tone |
| `usage`, `prompt` | nothing here: they have their own parts |
| a kind this console does not know | "Update" and the item's text |

A tool call card shows the kind (**Read**, **Edit**, **Delete**, **Move**, **Search**,
**Run**, **Think**, **Fetch**, **Switch mode**, **Tool**), the status tag, "The agent's
description:" with the title in italics, the locations, the command with its result when
Agentflow ran one for it, and a closed **Changes to `<path>`** for each diff. **Asked
first** marks a call that went through a request. **Ran without asking** marks one the
harness ran with its own tools although Agentflow's checks would have asked: the card
says that Agentflow could not stop it and to review the worktree.

A diff is built when it is opened: unchanged lines, `-` lines taken out and `+` lines put
in, with long unchanged stretches counted and left out. The sign is text, so the change
does not depend on colour. Terminal output is built when opened too.

**Staying quick.** Each update rebuilds only the blocks whose content changed; the others
keep their nodes, their open details and focus. Diffs and outputs cost nothing while
closed. The page draws at most 400 items and 100 tool calls.

**Following.** While you are at the end of the box, new output keeps the end in view.
When you scroll up or open a diff, the box stays where it is and **Show the latest (3 new
updates)** appears under it. When older items are no longer kept, the part shows
`agentflow ai status <id> --follow` to copy.

## Page states

| Case | The page shows |
| --- | --- |
| Before the first snapshot | "Waiting for live updates…" |
| Live, but no `ai` state | "The live stream has no AI session state for this repository yet. …" |
| No session | "No session has run in this repository yet." and the command to copy |
| Offline with values | the last values, a `.live-note` in its reserved room, and on each card, above the buttons, "Live updates are offline, so this request may already be answered or out of time." |
| A session that is no longer kept | the page moves to another session; focus goes to the page title |

## Accessibility

- The list is a list of buttons. The selected session is an `article` named by its `h2`;
  its parts are sections with `h3` headings; each card is a list item named by its `h4`.
- The stream box, the prompt, a diff and an output can take focus, so the keyboard can
  scroll them. Each has a name.
- Details are native `<details>`. Every action is a `button`.
- Announced through `#live-announcer`: a new request, on every page ("Claude Agent asks
  for your permission: write a file. Answer it on the AI sessions page"); and while the
  page is open a session that started, a change of state, a request's last minute and its
  end. At most three changes, then
  "and 2 more changes". The stream of output is not announced: it would never stop.
- When a card, a row or the selected session that holds focus goes away, focus moves to
  the session's name or the page title.
- A focus ring stays inside its own box where the box scrolls or sits against a
  neighbour (rows, the stream, diffs, outputs), so it is never cut off or drawn over.
- State never depends on colour alone. Reduced motion and forced colours are handled as
  in `live-stream.md`. Light and dark share one set of rules, on tokens only.
- Below 65rem the list moves above the session. Below 38rem facts stack, and the two
  answer buttons stack with a gap.

## In app.js

```js
const aiPage = AgentflowAI.createAI({
  root: document, request, announce,
  visible: () => !$("console-shell").hidden && pages[destination().screen] === "ai"
});
```

`ai` is in `screenNames` and `pages`. `liveTopics` includes `*/*/ai.session.**`: the `ai`
projection follows those events, and the stream sends a projection's state only to a
stream that follows a matching topic. The state arrives through `showRepository("ai")`
from `onSnapshot` and `onDelta`, `renderRepository` calls `aiPage.show`, `renderStream`
calls `aiPage.status`, `showPage` calls `aiPage.tick()`, and **Resync** clears the stored
state.

`ai` joins the console's screens in `internal/webui/destination.go` (lane 7.3), so
`agentflow ui --screen ai` opens the page.

## Tests and the fixture

`go test ./internal/webui -run TestAIBrowser` runs `testdata/ai/ai-test.js` in a browser
(set `AGENTFLOW_TEST_CHROME`) against a scripted stream and fake endpoints. It covers the
reader, the list and the selection, the cards and what may be allowed, a write with and
without its change, an own-tool request, unsafe and look-alike characters, a command
with its program and its variables' values, a link that leads elsewhere, a hidden character
shown as a mark, both requests
and their limits, a button that moved, hostile agent text, the stream with
200 items, diffs and output, Cancel, every page state, and that the page sends nothing
but the two requests. No test starts a harness or a session. To look at the page without
a backend:

```bash
AGENTFLOW_AI_DEMO=127.0.0.1:41736 go test ./internal/webui -run TestAIDemo -timeout 0
```

Then open `http://127.0.0.1:41736/w/first/`. Add `?view=stream` to watch output arrive,
`?view=ended` for a finished session, or `?view=empty` for no session.
`testdata/ai/demo.js` writes the frames and answers **Allow once**, **Reject** and
**Cancel**. Its fourth request is a command with a program inside the worktree, three
variables and a hidden character; its fifth is a read through a link.

`go test ./internal/webui -run 'TestAITurnsBrowser|TestAIDraftRouteConfirm'` runs
`testdata/ai-turns/ai-turns-test.js` and `ai-route-confirm-test.js` (the confirm step with a
route and a warning, against the fake draft endpoints). The first covers
between turns, the queue, turn headings, a raised ceiling, routed draft turns with their
route, the allow-rules sentences, what is announced, and that the page sends nothing. To
look at turns without a backend:

```bash
AGENTFLOW_AI_TURNS_DEMO=127.0.0.1:41740 go test ./internal/webui -run TestAITurnsDemo -timeout 0
```

Then open `http://127.0.0.1:41740/w/first/`. Add `?view=play` to watch a session move
through its turns, or `?view=raised` for a ceiling a later turn raised.

## Whose text it is (phase 11)

- The agent's own words stand in a container of their own, `.ai-agent-data`, with a dashed line at its start:
  messages ("The agent wrote"), thoughts, a tool call's description, a mode's name, an update of a kind the page
  does not know, and each row of the plan. No note of Agentflow has a dashed line.
- A tool call's description and a mode's name are one line beside Agentflow's tags. An emoji in them is written
  "[emoji]", as on a permission card.
- A name has `dir="auto"`; a path, branch, ID or command is isolated and reads left to right.
- A turn's heading is followed by who asked for it, from the stored turn data: "Asked by you.", "Asked by an
  agent." or "Asked from this console.". A transcript stored before phase 11 says nothing.
- A queued turn that never ran is a line of its own: "Never ran: Turn N was queued and never ran", with the reason.
- **Cancel session**: 10 s after "Cancel sent" without a stop, the page offers **Send the cancel again**. It asks
  first, as the first cancel does. The delegate and compare views do the same.
- **A write's change that is longer than its box**: Allow once waits until the box was scrolled to its end. A line under
  the box counts the lines still below. A change that fits is not held back, and Reject never waits.
- **A prompt** stands in a box that says who wrote the text, which is not always who asked for the turn: "You wrote
  this prompt.", "An agent wrote this prompt." (with the agent's dashed line), or "Agentflow built this prompt for a
  draft." for draft work, whoever asked. A person's follow-up turn that is not yet known to be draft work says so.
- **A permission card** shows the agent's description and its names for the choices whole and as they are: no cut,
  no folded lines, an emoji as it is. A request whose description or option name cannot be shown as it is cannot be
  allowed here.
- A sent cancel is kept per session.
