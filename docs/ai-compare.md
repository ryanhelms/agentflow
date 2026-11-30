# AI compares

`agentflow ai compare` runs one prompt on two to four ACP harnesses and shows their
changes, and on request their test results, side by side. This page is for the person
who runs compares and for reviewers of what a compare may do. The contract is the
"Phase 9 compare" section of
[the platform ADR](knowledge/engineering/decisions/event-driven-platform.md).

## Start a compare

```text
agentflow ai compare --harness claude-acp --harness gemini "Add a greeting"
agentflow ai compare --harness a --harness b --dry-run --json "Add a greeting"   # the plan only
printf 'Add a greeting\n' | agentflow ai compare --harness a --harness b -    # the prompt from standard input
```

Each harness runs as an ordinary `ai run` session (see [AI sessions](ai-sessions.md))
in its own new worktree and branch:

| | Where |
| --- | --- |
| Worktree | `<worktree.root>/<repository>/compare/<id>/<harness>-<id>` |
| Branch | `compare/<id>/<harness>` |
| Start | the HEAD commit of the worktree you run `ai compare` from |
| Record | `<agentflow home>/ai/compares/<id>/compare.json` |
| Diffs and test output | `<agentflow home>/ai/compares/<id>/runs/<harness>.diff` and `.test` |

Run it from a checkout whose `.git` is a folder, or from a linked worktree of one
(relative-path worktrees included). A submodule checkout or a `--separate-git-dir`
clone is refused `git_config`.

git creates each worktree with that worktree's own configuration. A global or system
`includeIf` (`gitdir:`, `onbranch:` or any other condition) can match the new
worktree but not your checkout, so agentflow reads every file such an `includeIf`
names, and the files they include, as if it matched. A filter, hook or diff driver in
one is switched off, and a key that agentflow refuses as a direct entry refuses here
too. A file that is missing is skipped. A folder or other non-file, or a path that
starts with `%(prefix)/`, refuses (`git_include`).

`worktree.root` is your personal setting (default `~/.worktrees`). A repository's
`worktree.root` is never used. A root inside a repository or an agentflow home is
refused (`worktree_root_unsafe`).

The ID is `aic_` and 16 hex characters, worked out from the repository, the start
commit, the harnesses in order and the prompt. The same request twice is refused
(`compare_exists`): a compare never reuses, overwrites or resets a worktree or branch.

## What you confirm

`ai compare` always asks first, whatever your autonomy settings say. The summary
shows:

- the start commit and branch, and the uncommitted paths the runs do not get;
- for each run: the harness, its command, the worktree and branch, the exact git
  command that creates them, the hooks and filters that will not run, the environment
  variable names, the limits and who started it;
- whether tests will run, the test command and its time limit;
- that the worktrees are kept until you discard them;
- the prompt.

An agent can start a compare (unless `ai.sessions.agent_start` is off). Its call
always returns this summary for you to approve, its `--yes` is ignored, and every
write and command its runs ask for waits for you.

## All runs or none

Under one lock agentflow writes the record, creates each worktree and starts every
session with one group start. The group counts against `ai.sessions.max_running` and
the hourly start limit together, so a compare of 3 or 4 harnesses needs
`max_running` raised from 2 (`limit_running`). When a worktree or the group start
fails, the compare is `failed` with that code. Nothing more starts, and what was
created stays.

## States

| State | Meaning |
| --- | --- |
| `creating` | the record is written; worktrees and sessions are being created |
| `running` | the sessions run |
| `ended` | every run ended; each has its diff |
| `testing` | your test command runs, one worktree at a time; if that process stops without finishing, the compare is `ended` again. Removing its `testing.lock` does not end it: the record names the testing process, and the compare stays `testing` until that process ends or every run's time limit (your `test_timeout` now, plus a minute) has passed |
| `done` | the tests ran |
| `failed` | a worktree or the group start failed (see the code) |
| `cancelled` | `ai cancel aic_...` cancelled the runs |
| `invalid` | shown only by `ai compare status` and the console: the record was changed, cannot be read, or names a worktree outside your `worktree.root` (see below); nothing acts on it |

## Diffs

When a run's session ends, agentflow lists its changes against the start commit on a
private index, never the worktree's own. Submodules and untracked nested repositories
are listed but not diffed. The diff is sanitized (terminal sequences and hidden
characters removed, known token shapes redacted), stored 0600, and cut at 1 MiB.
Status shows at most 64 KiB of each. When the repository's git configuration
refuses the listing (`git_include` and the other git codes), the run keeps no diff
and carries that code.

```text
agentflow ai compare status            # this repository's compares
agentflow ai compare status ID         # one block per run: harness, end code, files, diffstat, test
agentflow ai compare status ID --json  # the record, with each diff and test tail
```

A run whose harness made tool calls with its own tools carries a warning: "2 tool calls
ran without asking, and Agentflow's checks would not have allowed them without asking",
with the command that shows what they did. Tool calls include commands and fetches, so
the run's diff need not show them. In the console, the table that compares the runs
also says which run's harness acted this way.

Lines the harnesses wrote are prefixed `| `. A long line that wraps in the terminal has
the prefix only on its first row.

## Tests

Tests run only for you, a person at a terminal:

- after a foreground `ai compare` in your terminal, once every run has ended;
- later, with `agentflow ai compare test ID`, which shows the command and asks y/N.
  `--yes` is ignored, and an agent environment or a missing terminal is refused.

A compare an agent started never runs tests (`agent_compare`), even after the agent
applies its own confirmation token, and even when you run `ai compare test` on it.
Start the compare yourself to test it. Agentflow reads who started a compare from
`compare.json`, which a harness running as you can rewrite, so this rule does not
stop one that edits the record.

The test command comes only from your own settings:

```yaml
ai:
  compare:
    test_command: make check
    test_timeout: 10m
```

- agentflow splits it into words and runs it without a shell. Shell characters
  (`|;&<>$` and backquotes), quotes, backslashes and line breaks are refused.
- When `AGENTFLOW_HOME` names another home, your account's own `~/.agentflow` must
  hold the same command (`test_command_account`), and the lower time limit applies.
  An account home that does not exist yet holds no command, so it is refused too.
- The never-list and the repository boundary check the command. Its program is found
  on a PATH without entries inside any repository (the compared repository and every
  run's worktree included), and a program inside a repository is refused.
- The confirmation lists every worktree the command runs in.
- It runs in each worktree in turn, with a fixed environment (no credential values,
  no `AGENTFLOW_*` or `GIT_*` variables) and `AGENTFLOW_SESSION_REPO` set to the
  repository. Each run is its own process group, killed at the time limit or on
  Ctrl-C.
- The last 256 KiB of output is sanitized and kept 0600; status shows the last 64 KiB.

A test command runs code a model wrote, with your rights and without a sandbox.

## Cancel and discard

```text
agentflow ai cancel aic_0123456789abcdef    # cancels every running run; the worktrees stay
agentflow ai discard aic_0123456789abcdef   # only you: shows what is lost, asks y/N, removes
```

Nothing removes a compare's worktrees except your `ai discard`. `agentflow finish` and
`agentflow sweep` report them as protected. `ai discard` refuses while a run's
session runs, lists each worktree's changed, untracked and ignored files and unpushed
commits, and then removes each worktree and its branch, and the record.

What it lists:

- **Changed files**, including edits git status hides: a file marked assume-unchanged
  or skip-worktree, or whose index entry says it is unchanged, that differs from the
  commit. It ends in `(hidden from git status: <why>)`. A file that uses a filter, such
  as Git LFS, may be listed though unchanged.
- **Commits** that no branch or remote reaches, on the run's branch or held only by the
  worktree's own refs (`refs/worktree/*`, `refs/bisect/*`, `refs/rewritten/*`), its
  reflogs, its pseudorefs (`ORIG_HEAD`, `MERGE_HEAD`, `CHERRY_PICK_HEAD` and the others),
  or the branch's reflog.
  Every commit those files name is listed, even one you would not miss: listing more
  never removes more. A name the repository no longer has is skipped. A link, pipe or
  folder where one of those files belongs refuses (`changed`), and so do more than
  10,000 commits. A rebase, cherry-pick or revert in progress in a worktree refuses
  (`changed`), because its todo list names commits by short names: finish or abort it
  first.

If any of that changes before you answer, it removes nothing (`changed`). It binds the
paths and the commits, not what is in the files: an untracked or ignored file edited
after it listed it is still removed.

It does not check the contents of the repository's pack files, so an object changed
inside a pack is not seen, and an edit inside an `ident` keyword (`$Id$`) is not a
change, because git shows none.

These commands run the first `git` on your session `PATH`. On macOS, `/usr/bin/git` is
a shim that picks the real git from state a process running as you can change, so
none of these protections holds against such a process.

It refuses, and removes nothing, when anything inside a worktree is named `.git`, or
is a folder that holds `HEAD` with `objects` and `refs` or with `commondir`
(`nested_repository`): a nested repository, a bare repository, a worktree's git folder
or an initialized submodule would lose commits and files
it cannot list. Move that repository out of the worktree, or remove
the worktree yourself. An uninitialised submodule folder does not refuse. agentflow
looks again just before it removes, but a repository created in the worktree after
that last look, as the removal runs, is not seen and is deleted with it. Do not
discard a compare while something still writes in its worktrees.

It also refuses when a worktree's `.git`, `gitdir` or `commondir` names another
repository (`git_config`), or when the repository's `shallow` file cuts the history at
a commit the removal would lose (`shallow_history`). Remove such a worktree yourself.

Discard, tests and cancel act only on what the compare made. A record whose run names
any other worktree or branch (`compare.json` is in a folder a harness could write) is
refused with `record_changed`, and nothing acts on it. So is a record that is not a
regular file, or that agentflow cannot read. `ai discard` holds the testing lock while it removes,
so no `ai compare test` starts meanwhile.

Each run's worktree must also be exactly
`<worktree.root>/<repository>/compare/<id>/<harness>-<id>` under your `worktree.root`
as it is now. Otherwise the compare is refused with `outside_worktree_root`: status
lists it `invalid`, and discard, tests and cancel refuse it. If you changed
`worktree.root` after the compare started, set it back to discard the compare, or
remove its worktrees yourself with `git worktree remove` and its branches with
`git branch -D`.

`ai compare status` and the console list every such record as `invalid` with its ID
and code, and nothing from the file. A record that names another repository is listed only there. A
record that names no repository it can read is listed in every repository. Cancel and discard also reach a
session of the compare that a failed start launched but did not record.

## Events

`ai.compare.changed` carries the compare ID, its state and code, and counts of runs,
ended runs, passed and failed tests. It never carries the prompt, a path, a harness
name, a diff or test output.
