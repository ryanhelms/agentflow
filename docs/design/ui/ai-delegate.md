# The delegated-session view

The delegated-session view is the **Delegated sessions** panel on the AI sessions page
(`#ai`), below the sessions. It shows the sessions this repository delegated to another
one with `agentflow delegate --harness`. In it you follow a session, cancel it and read
how to answer what it asks. It starts nothing and answers nothing. The contract is in the
[ADR](../../knowledge/engineering/decisions/event-driven-platform.md), section "Phase 9":
"AI projection and console routes" gives the state, "views" the states, and R4 the rule
that home never answers. The view follows [live stream patterns](live-stream.md) and the
look of the [AI sessions page](ai-panel.md). The [compare view](ai-compare.md) is its
sibling and shares its parts.

| File | Holds |
| --- | --- |
| `console/src/console/organisms/ai/DelegateView.tsx` | the view (`#ai-delegate`): the list, the selected delegation, its stream and its requests |
| `console/src/console/screens/ai/delegate-model.ts` | the reader, the states and their words; `cdLine`, the one quoted command |
| `console/src/console/screens/ai/delegate.ts` | `DelegateController`: the selection, Cancel, the cards and what is announced |
| `console/src/console/molecules/ai/` | the parts both phase 9 views draw with: marked text, a command to copy, the stream, Cancel |
| `console/src/console/screens/ai/part.tsx` | the mount lines: it creates the controller as `delegations` and registers the view and its jump button |
| `console/src/console/organisms/AiPage.tsx` | the line of jump buttons; feeds the views the `ai` state and the stream's state |
| `console/src/console/host.ts` | follows `*/*/ai.delegate.**` |
| `console/src/console/classic.css` | every rule of the view (`ai-delegate-`), tokens only |

## Three rules the view keeps

| Rule | How the view keeps it |
| --- | --- |
| The console starts no delegation | No form, no input and no start button. The panel ends with `agentflow delegate --repo NAME --harness HARNESS "TASK"` to copy |
| Home follows and cancels; it never answers (R4) | A waiting request has no **Allow once** and no **Reject**. Its card ends with the two commands that answer it in the other repository |
| Agentflow removes nothing by itself | No button discards. An ended delegation shows `agentflow ai discard <id>` to copy, with what that command does |

## Everything shown comes from the stream

The delegations are `AIState.Delegations` of the repository's `ai` state
(`internal/webui/projection_ai_state.go`). Nothing polls. The view sends one request:

| Request | When | Body | Answer |
| --- | --- | --- | --- |
| `POST api/ai/cancel` | **Cancel the session**, after the second question | `{"session": "ais_…"}`, the delegated session's ID | `202 {}` |

The result arrives as a new state. Only an ID of the form `ais_` and 32 hex digits, or
`aic_` and 16, is ever sent.

## Names, paths and agent text are never trusted

The target's name, the worktree path, the harness's name and everything the session says
are untrusted. So:

- All of it is set with `textContent`. Nothing is read as HTML, Markdown is shown as its
  source, and no address becomes a link.
- The agent's words sit in the dashed box, under **Written by the agent. Agentflow did not
  check this text.**, as on the sessions page.
- A hidden character that Agentflow wrote as `<U+XXXX>` is drawn as a mark. One that
  arrives as itself shows as `�`.
- A target's name and a harness's name are shown without emoji, as the agent's words on a
  request card are. So no name can put a mark such as ✅ beside a state.
- Agentflow's own words (headings, labels, state names, what a command does) never
  contain it.

## Commands the view offers to copy

Each command is shown in a box that wraps, with **Copy**. Under it, in Agentflow's words,
is only what the command itself does.

| Command | Holds | Said about it |
| --- | --- | --- |
| `agentflow ai respond <session> <ask> --allow` | two IDs of a fixed form | "It prints the request and asks y/N before it allows it. It works only in your own terminal, and it says so when the request cannot be allowed." |
| `agentflow ai respond <session> <ask> --reject` | the same | nothing: it rejects, and the view does not say that it asks |
| `agentflow ai status` | fixed words | lists every waiting request with the commands that answer it |
| `agentflow ai status <session> --follow` | one ID | prints the whole session, when older output is not shown |
| `agentflow ai discard <id>` | one ID | "It lists what would be lost (changed and untracked files, and commits on no other branch), then asks y/N. When it cannot read a worktree safely, it removes nothing and says what to do by hand. Only you can run it. This page removes nothing." |
| `cd <worktree>` | the path, quoted | goes to the delegation's worktree |

Every command but the last holds only Agentflow's words and IDs the reader accepted by
their form (`aid_`, `ais_`, `ask_` and hex digits), so no shell reads anything in them.
They are safe on Windows too.

**The `cd` line is the one place a name reaches a command.** `cdLine` builds it:

- The path is `~/…` or absolute. `~/` stays outside the quotes, so the shell puts the home
  folder there.
- The rest is written as it is only when every character is a letter, a digit or one of
  `_ . / -`. Otherwise it is written in pieces: text in single quotes, and each run of
  single quotes and backslashes in double quotes with the backslash doubled. That is the
  draft view's quoting ([ai-draft.md](ai-draft.md), "A candidate"): no quote or backslash
  is left inside single quotes, because fish reads `\'` and `\\` there as escapes. So
  `$(…)`, backticks, `;`, line breaks and `x\'; touch p; echo '` in a name stay part of
  the folder's name in bash, zsh and fish.
- No line is offered, and the path is shown as text with the reason, when the path has a
  hidden character, when Agentflow wrote one out as `<U+XXXX>` (the text is then not the
  folder's real name), when the path is neither `~/…` nor absolute, when it is longer than
  1,024 characters, and on Windows.

The worst a wrong path can do is fail or go to another folder: the line never holds a
second command.

## The list and the states

Delegations come newest first, at most 20; the summary says so when the list is full. The
view chooses one only when you have none: the first that waits, else the first that still
runs, else the newest. A live update never changes the delegation you are reading.

| State | Tag | Tone | You can |
| --- | --- | --- | --- |
| `creating`, no session yet | Creating | `--info` | wait; "Cancel appears here once the session has started." |
| `started`, no session yet | Starting | `--info` | wait |
| the session's `starting`, `initializing`, `creating` | Starting | `--info` | **Cancel session** |
| `running` | Running | `--info` | follow the stream; **Cancel session** |
| `waiting` | Waiting for an answer | `--warn` | read each request and copy the command that answers it; **Cancel session** |
| `cancelling` | Cancelling | `--warn` | wait |
| `ended` | Finished, Cancelled, Stopped, Refused or Failed, by the session's code, as on the sessions page | | read the changed files; copy the `cd` line and the discard command |
| `failed` | Failed | `--bad` | read why; copy the discard command |
| `discarded` | Discarded | neutral | nothing: it is gone |
| a state this console does not know | Unknown state | neutral | read the reason code |

Once a delegation has its session, the session's state decides the tag. A failed
delegation says why in words for git's refusals (`git_include`, `git_config_name`,
`git_config_unsafe`, `git_partial_clone`, `git_config`, `branch_exists`,
`worktree_exists`, `path_in_repository`, `changed`) and for a session that did not start;
any other code shows as "Reason code `<code>`." It always ends with "Nothing is undone:
what was created is kept."

## The selected delegation

From top to bottom:

| Part | Shows |
| --- | --- |
| Heading, tag, one sentence | "Delegation to billing-api", the state and what it means |
| Offline note | on a delegation that still runs, while live updates are offline |
| **Cancel session** | asks once more; focus lands on **Keep it running** |
| Requests that wait | the warning box, see below |
| Facts | the repository, who started it, the limits, the worktree, the branch and the commit it starts from ("Agentflow fetched nothing, so the commit can be old.") |
| **Delegation details** | closed: the IDs, the harness, the home folder, the times |
| **Task** | the task as Agentflow sent it to the harness |
| **What the agent did** | the session's stream: messages, thoughts, tool calls with their files, changes and output, and Agentflow's notes. It follows the newest output while you are at its end |
| **Changed files** | once the session ended |
| **The worktree is kept** | once it is over: the `cd` line and the discard command |

**Limits** reads "Agentflow asks before anything a delegated session does through it,
except reading inside its worktree, whoever started it. Only you can allow, in the other
repository. A harness can also act with its own tools, which Agentflow cannot stop." (R1,
and the residual risk of "Phase 9 security"). The view does not say that a session asks
before everything: the ceiling binds only what reaches Agentflow.

A failed delegation may have created nothing. Its last part is headed **What was created
is kept**. It reads "A worktree and a branch that were created before the failure stay in
the other repository until you discard them. The failure may have come before either was
created.", and the `cd` line is offered "if the folder was created". The view never says
that a failed delegation's worktree exists.

## Requests that wait

The box has the warning tone of the permission cards and no answer button. It reads "This
page cannot answer. An answer counts only when it is given in the other repository, and
only you can allow a request. Use a terminal:", then step 1, the `cd` line, and step 2,
the cards.

Each card shows the kind of request, the agent's words in their dashed box, and what
Agentflow checked: the command and the program it starts, or the files and where a link
leads, the folder, why it asks, and when Agentflow rejects it if nobody answers.

**What a card leaves out is said on the card:** "Not shown here: the change the write
would make, the variables the command sets and their values, the agent's names for its
choices. The allow command prints the whole request in the terminal before it asks you."

When the state counts more requests than it carries, the box says how many the page
cannot show and offers `agentflow ai status`, which lists them in the worktree.

**A card stays where it is while its request waits.** A card is the same element across
updates, keyed by the session, the request and its fingerprint, and a new request goes
below the others. So an update takes no focus from a card, and a card moves only when one
above it went away. When a card does move, by an update or by anything else on the page,
its **Copy** buttons wait 1.2 seconds before they copy (`aria-disabled`, as the answer
buttons of the sessions page). A click in that time copies nothing and is answered with
"The requests moved, so nothing was copied. Check the command, then press Copy again."
Without this, a click aimed at one request could copy the allow command of the request
that moved up under the pointer. Focus in a card that went away lands on the delegation's
heading.

## What is cut

| Cut | The view says |
| --- | --- |
| More than 20 delegations | "Only the 20 newest are shown." |
| Older output of a session | "Older output is not shown here. In a terminal in this repository, this prints the whole session:" and the command |
| A tool call's change longer than Agentflow keeps | "This change is longer than Agentflow keeps. The rest is not shown." |
| 200 changed files | "The list stops at 200 files." |
| Requests the state does not carry | the count, and `agentflow ai status` |

## Page states

| Case | The view shows |
| --- | --- |
| Before the first state | nothing; the page reads "Waiting for live updates…" |
| A daemon that sends no delegations | "This console's daemon does not show delegated sessions. Update Agentflow, …" |
| No delegation yet | "No session has been delegated from this repository yet." and the command to copy |
| Offline with values | the last values; a delegation that still runs says the page may be behind |
| Reconnecting, resyncing | the last values; the top bar's indicator alone says it |
| A delegation that is no longer kept | the view moves to another one; focus goes to the panel's heading |

## Accessibility

- The panel is a section named by its `h2`. The list is a list of buttons; the selected
  row has `aria-current="true"`. The selected delegation is an `article` named by its
  `h3`; its parts have `h4` and a request card `h5`.
- **Delegated sessions** and **Compares**, in the line "Further down this page" above the
  draft panel, are buttons that move focus to each panel's heading. They carry the counts.
- Focus never moves by itself, except off a control that went away: to the delegation's
  heading, or the panel's heading when the delegation went away.
- Announced through `#live-announcer`: on every page, "The session delegated to
  billing-api waits for an answer. It can be answered only in that repository."; while
  the page is open, a delegation that started and a change of state. At most three
  changes, then "and 2 more changes". The stream of output is not announced.
- The stream box, a change and an output take focus, so the keyboard can scroll them.
  Every action is a `button`; details are native `<details>`.
- State never depends on colour alone: the tag's text carries it, and the mark's shape
  repeats it. Light and dark share one set of rules, on tokens only.
- The console is desktop only: its window is at least 1280 px wide. A command wraps in
  its box, so `--allow` and `--reject` are never out of sight; **Copy** copies the
  command without the line breaks.

## How the view is fed

The `ai` part (`screens/ai/part.tsx`) creates the view's controller as `delegations`.
The page (`organisms/AiPage.tsx`) calls the part's `show` with each `ai` state, `status`
with the stream's state and `tick` when the page comes into view or leaves it; the part
passes each on to `delegations`. The stream's topics in `host.ts` include
`*/*/ai.delegate.**` and `*/*/ai.compare.**`: the stream sends the `ai` state after an
event only to a stream that follows a matching topic.

## Tests and the fixture

`go test ./internal/webui -run TestNextAIDelegate` runs
`testdata/next/ai-delegate-test.js` in a browser (set `AGENTFLOW_TEST_CHROME`)
against a scripted stream and the fake cancel endpoint. It covers the quoting (each `cd`
line is read back by a real bash, zsh and fish when they are installed, as an argument of
`printf`), when no line is offered, the reader, every state, the stream, the requests
with their commands, cards that keep focus across an update and wait after they moved, a
failed delegation, a path with a hidden character, Windows, Cancel and its refusal,
hostile names and agent text, a lost connection, and that the view sends nothing but the
cancel. No test starts a harness, a session or a worktree.

`testdata/ai-delegate/demo.js` writes the frames of both views for the UI review
(`TestNextUIReviewBrowser`, pages `ai-delegate` and `ai-compare-four`), which audits them
at 1280 and 1440 px. It answers both **Cancel** buttons.
