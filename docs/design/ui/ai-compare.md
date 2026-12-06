# The compare view

The compare view is the **Compares** panel on the AI sessions page (`#ai`), below the
delegated sessions. A compare (`agentflow ai compare`) runs one prompt on two to four
harnesses, each in its own new worktree. In the view you follow the runs, cancel them and
read their diffs and test results side by side. It starts no compare, runs no test, merges
nothing and removes nothing. The contract is in the
[ADR](../../knowledge/engineering/decisions/event-driven-platform.md), section "Phase 9":
"AI projection and console routes" gives the state, "views" the states, and "compare" what
a compare does. The view follows [live stream patterns](live-stream.md) and shares its
parts with the [delegated-session view](ai-delegate.md).

| File | Holds |
| --- | --- |
| `console/src/console/organisms/ai/CompareView.tsx` | the view (`#ai-compare`): the list, the selected compare, the runs side by side |
| `console/src/console/screens/ai/compare-model.ts` | the reader, the states and their words, how a diff is read |
| `console/src/console/screens/ai/compare.ts` | `CompareController`: the selection, Cancel and what is announced |
| `console/src/console/molecules/ai/` | the parts both views draw with (marked text, a command to copy, Cancel) |
| `console/src/console/screens/ai/part.tsx` | the mount lines: it creates the controller as `compares` and registers the view and its jump button |
| `console/src/console/organisms/AiPage.tsx` | feeds the views the `ai` state and the stream's state |
| `console/src/console/host.ts` | follows `*/*/ai.compare.**` |
| `console/src/console/classic.css` | every rule of the view (`ai-compare-`), tokens only |

## Four rules the view keeps

| Rule | How the view keeps it |
| --- | --- |
| The console starts no compare | No form and no start button. The panel ends with `agentflow ai compare --harness HARNESS --harness HARNESS "PROMPT"` to copy |
| Tests run only for a person, in a terminal | No button runs a test. An ended compare shows `agentflow ai compare test <id>` to copy, with what it does |
| Agentflow removes nothing by itself | No button discards. A compare that is over shows `agentflow ai discard <id>` to copy |
| A diff is the model's text | It is shown as text in a box of its own, and nothing in it is a link |

## Everything shown comes from the stream

The compares are `AIState.Compares` of the repository's `ai` state
(`internal/webui/projection_ai_state.go`). Nothing polls. The view sends one request:

| Request | When | Body | Answer |
| --- | --- | --- | --- |
| `POST api/ai/cancel` | **Cancel the compare**, after the second question | `{"session": "aic_…"}`, the compare's ID | `202 {}` |

## Harness names, paths, diffs and test output are never trusted

- All of it is set with `textContent`. A diff or an output that holds markup shows that
  markup as text; no address becomes a link.
- A hidden character Agentflow wrote as `<U+XXXX>` is drawn as a mark. One that arrives
  as itself shows as `�`.
- A harness's name is shown without emoji, so no name can put a mark such as ✅ beside a
  run's state or test result.
- The lead of the runs says whose text it is: "A harness's name, the paths, a diff and
  test output are text from the harness, the model and the repository, shown as plain
  text. Agentflow did not check them, and no address in them is a link."
- **No command holds any of it.** The three commands the view offers hold only Agentflow's
  words and an ID of a fixed form (`aic_` and 16 hex digits, `ais_` and 32), so no shell
  reads anything in them, on any platform. The view offers no command that names a
  worktree.

| Command | Said about it |
| --- | --- |
| `agentflow ai compare test <id>` | "It shows the test command from your own settings and asks y/N. Then it runs that command in each worktree, without a shell. The command runs code a model wrote, with your rights and without a sandbox. This page runs nothing." |
| `agentflow ai discard <id>` | "It lists what would be lost in each worktree (changed and untracked files, and commits on no other branch), then asks y/N. When it cannot read a worktree safely, it removes nothing and says what to do by hand. Only you can run it. This page removes nothing." |
| `agentflow ai status <session> --follow` | follows one run in a terminal |
| `agentflow ai status` | lists every waiting request with the commands that answer it |

## The list and the states

Compares come newest first, at most 20. The list sits above the selected compare, not
beside it, so the runs get the whole width. The view chooses a compare only when you have
none: the first with a run that waits, else the first that still runs, else the newest.
The summary and the **Compares** jump button count the runs that wait ("1 compare · 1
running · 1 run waits for your answer.").

| State | Tag | Tone | You can |
| --- | --- | --- | --- |
| `creating` | Creating | `--info` | **Cancel compare** |
| `running` | Running | `--info` | follow each run; **Cancel compare** |
| `ended` | Runs ended | `--ok`; `--warn` when a run kept no diff, did not end well or acted without asking | read the diffs; copy the test command and the discard command |
| `testing` | Testing | `--info` | read each result as it arrives; stop the tests with Ctrl-C in their terminal |
| `done` | Done; **Tests failed** when a test did not pass | `--ok` only when every run has a diff, passed and asked first; `--warn` when a run has no test result, kept no diff, did not end well or acted without asking; `--bad` for Tests failed | read each test's result beside its diff; copy the discard command |
| `failed` | Failed | `--bad` | read why; copy the discard command |
| `cancelled` | Cancelled | neutral | copy the discard command |
| `invalid` | Invalid record | `--bad` | nothing: the page shows the compare's ID, the reason code and its sentence (`record_changed`, `outside_worktree_root`), says that nothing acts on the compare, and offers no cancel, no test and no command |
| a state this console does not know | Unknown state | neutral | read the reason code |

A compare never reads as a green success over a failed test, a run without a diff or a
run whose harness acted without asking. The sentence under the tag says how many runs it
concerns ("The tests did not pass in 1 of 2 runs.", "1 run kept no diff or did not end
well: its card says why.", "Codex CLI acted without asking Agentflow first.", "The
harnesses of 2 runs acted without asking Agentflow first."). The compare's row in the
list says it too: "1 run acted without asking".

Every compare is titled "Compare of N harnesses", so its ID (`aic_…`) stands in its row
and beside its title. It tells two compares apart, and it is the ID the commands take.

**Cancel compare** asks once more: "Cancel this compare? Every run that still runs stops,
and requests that wait are rejected. Files the runs already changed stay as they are, and
so do the worktrees and their branches." It is absent while tests run: they run in a
terminal and stop there.

## The selected compare

| Part, top to bottom | Shows |
| --- | --- |
| Heading, tag, one sentence | "Compare of 2 harnesses", the state and what it means |
| Offline note, **Cancel compare** | as on the delegated-session view |
| Runs that wait | "1 run waits for your answer. Its card below has the command that lists the request." The compare's own tag stays **Running**, so this line says what waits on you |
| Runs that acted without asking | "Codex CLI acted without asking Agentflow first. Its card below says more. See what it did before you rely on the diffs or run tests." With more than one: "The harnesses of 2 runs acted … Each one's card below says more. See what they did …". The end fits the state: "the diffs or run tests" when tests have not run, "the diffs or the test results" while they run and after, "these runs" otherwise. It stands above the tests |
| **Tests** | whether tests ran, and the command that runs them (below) |
| **The runs at a glance** | a table: for each harness the run's state, the number of changed files, the lines put in and taken out, and the test result. A run that still goes reads "Not yet" |
| **The runs, side by side** | one card for each run |
| Facts | the compare's ID, who started it (for an agent: "Agentflow asks you before anything its runs do through it, except reading inside their worktree. A harness can also act with its own tools, which Agentflow cannot stop."), the base commit ("Every run started from it. Changes that were not committed then are not in the runs."), the branch, the times |
| **The worktrees are kept** | once it is over: the discard command. A failed compare reads **What was created is kept**: not every worktree may exist |

### Tests

| Case | The box says |
| --- | --- |
| Runs still going | "Tests run only after every run has ended, and only when you start them in a terminal." |
| `ended`, `not_run: needs_person` | "Tests have not run. Only you can run them, in a terminal in this repository:" and the command |
| `ended`, `not_run: no_test_command` | that no test command is set, that Agentflow takes it only from your own settings and never from the repository, the setting's name, **Open the AI settings**, then the command |
| `testing` | where the tests run and how to stop them |
| `done` | "The tests ran: 1 passed, 1 did not." |
| `failed`, `cancelled` | "Tests have not run." |

### One run

The runs are a grid. Every run has the same five parts in the same rows, so a part starts
at the same height in each run and two diffs can be read across:

| Part | Shows |
| --- | --- |
| Name | the harness's name and ID, the run's tag and one sentence |
| Where it ran | the worktree, the branch and the session ID. A run that still goes offers `agentflow ai status <session> --follow`. A run that waits says "This page cannot show or answer this run's request." (or "2 requests of this run wait. This page cannot show or answer them.") and offers `agentflow ai status` |
| **Changed files** | the count and the list, in a box that scrolls |
| **Diff against the base commit** | git's summary, then the diff |
| **Tests** | the result tag and the end of the output |

The view reads four run fields of `AICompareRun`:

| Field | Use |
| --- | --- |
| `asks` | the run's waiting requests. A run with one or more reads **Waiting for you**, and the counts in the row, the summary, the jump button and the line at the top come from it. A daemon that sends no count says it with the state `waiting` alone |
| `diff_code` | git's refusal code when the diff was refused. The run reads **No diff kept** with the reason in words. `code` stays the session's end code. An older daemon sent the refusal as `code`, which is still read |
| `unasked` | the tool calls the run's harness made with its own tools that Agentflow's checks would not have allowed without asking. They include commands and fetches, so the diff need not show them. A run with one or more carries the tag **Ran without asking**, a warning above its diff ("The harness made 2 tool calls with its own tools, and Agentflow's checks would not have allowed them without asking. Agentflow could not stop the actions themselves. This run's diff shows only files in this worktree; what the harness did may be elsewhere. See what it did with the command below before you rely on this run or run its tests.") and the command `agentflow ai status <session>`. A run Agentflow stopped for it (`code` `unasked`) reads "… could not stop the action itself, and stopped the session afterwards." The projection sends the larger of the record's and the session's count. Anything but a whole number above 0 reads as none |
| `files_listed` | whether an empty `files` means no change. `true`: "Agentflow found no file that differs from the base commit." `false`: "Not listed", with the reason: git refused, the run did not start, or "Agentflow did not read this run's changes." |
| `branch` | shown as text beside the worktree. No command holds it |

A run's tag is its session's (Finished, Cancelled, Stopped, Failed, …). A run that ended
with a git refusal reads **No diff kept**, with the reason in words, and its files read
"Not listed: Agentflow ran no git command to read this run's changes." A run that did
not start reads "Not listed: this run did not start." The view never says that such a run
changed nothing.

In a diff, every line keeps its first character (`+`, `-` or a space). Put-in lines are
green, taken-out lines red, `@@` lines blue and a file's header lines bold, so colour only
repeats what the character says. A line of a change that looks like a header (`--- x`
inside a hunk) stays a change. The diff box takes focus and has the name "Diff of
`<harness>`".

A test result is **Passed**, **Failed**, **Timed out** or **Refused**; the last two say
what happened in a sentence.

## What is cut or left out

| Cut | The view says |
| --- | --- |
| More than 20 compares | "Only the 20 newest are shown." |
| A diff Agentflow cut (`cut`) | above the diff: "This diff is cut to fit: it is longer than Agentflow shows. The rest is in the worktree." |
| A diff longer than the page draws (6,000 lines or 70,000 characters) | above the diff: "This page shows the first 6,000 lines of what it received. The rest is in the worktree." The size beside the heading reads "17.6 KiB of 20.5 KiB shown" |
| Counts from a cut diff | the table reads "+5,999 −0, in the part shown" |
| More than 200 files | "and 50 more files that this page does not list." |
| Test output | "The end of the output. Agentflow keeps only the end of a long output." The page keeps the end too, and says so when it cuts |
| No diff | why: the run kept none, Agentflow sent none, or it found no changed file |
| More runs than the page draws | "This compare has 1 more run than this page shows." |

## Page states

| Case | The view shows |
| --- | --- |
| Before the first state | nothing; the page reads "Waiting for live updates…" |
| A daemon that sends no compares | "This console's daemon does not show compares. Update Agentflow, …" |
| No compare yet | "No compare has run in this repository yet." and the command to copy |
| Offline with values | the last values; a compare that still runs says the page may be behind |
| Reconnecting, resyncing | the last values; the top bar's indicator alone says it |
| A compare that is no longer kept | the view moves to another one; focus goes to the panel's heading |

A live update replaces a part of a run only when that part changed, so a diff you scrolled
stays where it is when a test result arrives beside it.

## Accessibility

- The panel is a section named by its `h2`. The list is a list of buttons; the selected
  row has `aria-current="true"`. The selected compare is an `article` named by its `h3`;
  its parts have `h4`, and each run is a list item with an `h5`.
- The table has a caption, column headers and a row header for each harness. It gives a
  screen reader the comparison that the grid gives the eye. Its box takes focus, so the
  keyboard can scroll it sideways when it is wider than its box.
- The file list, the summary, the diff and the test output take focus, so the keyboard
  can scroll them. Each has a name with the harness in it.
- Announced through `#live-announcer`: on every page, "A compare run waits for your
  answer. Answer it in a terminal."; while the page is open, a compare that started and a
  change of state. A diff is never announced.
- Focus never moves by itself, except off a control that went away.
- State never depends on colour alone. Light and dark share one set of rules, on tokens
  only. Forced colours keep every border.
- The runs sit side by side while each has at least 24rem. Narrower, they stack, in the
  order of the compare. The table scrolls sideways before its words break.

## Tests and the fixture

`go test ./internal/webui -run TestNextAICompare` runs
`testdata/next/ai-compare-test.js` in a browser (set `AGENTFLOW_TEST_CHROME`)
against a scripted stream and the fake cancel endpoint. It covers how a diff is read, the
reader, every compare and run state, the runs side by side, hostile names, paths, diffs
and output, what is cut and counted, a run without a diff, the test box in each case, the
commands, Cancel and its refusal, a part that survives an update, a lost connection, and
that the view sends nothing but the cancel. No test starts a harness, a session, a
worktree or a test command. The fixture for a design review is the one of the
[delegated-session view](ai-delegate.md): `testdata/ai-delegate/demo.js`, which
`TestNextUIReviewBrowser` audits at 1280 and 1440 px.

## Phase 11 changes

- From 85 rem on, three or four runs stand in one row.
- The glance table has an **Asked first** column, a run that starts to act without asking is announced once, and a run's two tags are one group.
- An invalid record does not count toward the newest compares the page lists, so a full list never hides it.
