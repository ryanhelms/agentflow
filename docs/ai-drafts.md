# AI drafts

A draft is text a harness writes for one existing agentflow operation: a commit
message, a PR title and body, a ticket, acceptance-criteria checks, replies to
review threads or end-of-day notes. A standup draft is a summary for you to read:
no operation takes it. A draft is only a candidate. Agentflow never applies it: you, or the
agent that asked, run the operation with its fields, through that operation's normal
checks and confirmation.

Drafts are off until you route a feature to a harness. Each feature is off on its
own, and a feature that is off sends nothing anywhere.

## Commands

| Task | CLI | MCP tool |
| --- | --- | --- |
| See what a draft would send, without sending it | `agentflow ai draft FEATURE --dry-run [--show-prompt]` | `agentflow_ai_draft` with `dry_run: true` |
| Make a draft (always confirmed first) | `agentflow ai draft FEATURE [inputs] [--yes] [--json]` | `agentflow_ai_draft` |
| See a finished draft | `agentflow ai status SESSION` | `agentflow_ai_status` with `session` |
| Get the work to write yourself (a read; nothing starts) | `agentflow ai work FEATURE [inputs] [--json]` | `agentflow_ai_work` |

`FEATURE` is one of `commit`, `pr`, `ticket`, `ac`, `reply`, `standup` and `eod`. The
inputs belong to their own features: `--path P` (commit), `--text TEXT` or `--text -`,
`--template`, `--template-revision`, `--project`, `--type` and `--link-to` (ticket),
`--key KEY` (ac), `--thread ID` (reply) and `--since D` (standup and eod; `since_hours`
for the MCP tools). `--hint TEXT` works for every feature. An input that belongs to
another feature is refused (`usage`).

`--yes` skips the question for a person. For an agent it is ignored: the agent shows you
what would be sent and applies the confirmation only after you approve.

```text
agentflow ai draft commit --dry-run           # the manifest: what would be sent
agentflow ai draft commit --dry-run --show-prompt   # also the exact prompt, on your terminal only
agentflow ai draft commit                     # asks you to confirm, then waits for the draft
agentflow ai draft pr --json                  # the draft as JSON
```

`--dry-run` sends nothing and starts nothing. When `AGENTFLOW_HOME` is a temporary home
and your own account's home routes the feature to another harness, a real draft is
refused (`feature_off_account`); the dry run still shows the manifest and names that
refusal at its end (`would_refuse` in JSON).

`--ai` on `commit`, `pr`, `ac`, `task create` and `review reply` makes a draft and
then runs that command's normal flow after you accept it. It is for a person at a
terminal only.

### Drafts run only in a task worktree

In the primary checkout every draft is refused with `primary_checkout`: `ai draft`
(its `--dry-run` too), every `--ai`, `agentflow_ai_draft` and the console's
**Draft**. The refusal comes before every other check except `nested`, so it is the
same whether the feature is on or off. Start a task worktree and draft there:

```text
agentflow start <task> --worktree
```

A subdirectory or a symlink of the primary checkout is the primary checkout. Agentflow
asks git and reads the `.git` entry on disk, and both must name the same linked
worktree:

- the nearest `.git` must be a file, not a link, naming `<common>/worktrees/<name>`;
- that folder's `commondir` must name `<common>`, and its `gitdir` must name the same
  `.git` file back.

So `GIT_DIR`, `GIT_WORK_TREE` or `GIT_COMMON_DIR` in the environment, or a `.git` file
copied from a real worktree, cannot make the primary checkout look like one. `ai status`
still works there. For `--ai`, an agent or a command without a terminal is refused
`needs_person` first, as before.

**A worktree moved with plain `mv` is refused** (`primary_checkout`) until you run
`git worktree repair` in it: its `gitdir` record still names the old place.

**What this check cannot stop.** It reads files that anyone running as your user can
write. An agent running as you can forge both sides on disk, a `.git` file and a
matching admin folder with `commondir` and `gitdir`, and so make a folder of the primary
checkout look like a linked worktree. The refusal keeps drafts out of the primary
checkout by mistake or by an ordinary tool call. It is not a boundary against a program
that already writes to your repository's git folder.

## Where a draft runs

agentflow routes every draft on three things only: the feature, who asks, and whether
an agentflow session is active in the worktree. The request's text, the diff, the task
and review text never choose where it goes.

| Who asks | An `ai run` session is active in the worktree | None is active | Primary checkout |
| --- | --- | --- | --- |
| A person at a terminal (`ai draft`, `--ai`) or in the console | `session`: queued as that session's next turn | `draft`: a fresh draft session in an empty folder | refused |
| An agent with `agentflow_ai_draft` | `draft` | `draft` | refused |
| An agent with `agentflow_ai_work` | `caller`: the agent writes the text itself | `caller` | refused |

- "Active" means an `ai run` session (resumed ones too) that is starting, running,
  waiting on a request or idle between turns. A draft, a cancelling session and an
  ended one are not active.
- A delegated or compare session never takes routed work: with one running, a draft
  goes to a fresh draft session.
- The feature must still be on (`ai.features.<feature>.harness`) before a draft sends
  anything, even when it goes to the active session. The data then goes to that
  session's harness, and the confirmation names it.
- The confirmation and the result carry `route`: `target`, the `session` and its
  `harness` for `session`, and agentflow's reason.

**A draft queued on a session you started runs under your allow rules.** The diff, task
and review text in it were written by others and can make that session write files or
run commands your rules allow, without asking. The confirmation says so, and agentflow
always asks for it, even when your autonomy for `ai.draft` is `auto`: `--yes` answers it
for `ai draft`, `--ai` asks you at the terminal, and the console's click confirms it.
`ai draft --dry-run` shows the route and the same warning. A session an agent started
still asks before writes, and a draft for it follows your autonomy.

A draft queued on the session is a follow-up turn, not a start: the draft limits on
starts and running drafts do not apply. `ai draft` and `--ai` then wait for the turn's
draft and return it as they do for a draft session, with `route` and `turn`:

- The draft's time limit (`ai.drafts.max_duration`) counts from the turn's start.
  Before that, agentflow waits at most the session's own time limit for the turns ahead
  of it.
- When the wait ends first, or you press Ctrl-C, the turn stays queued. The answer is
  `{session, turn, state: queued, route, next}`, and the draft appears in
  `agentflow ai status SESSION` (`turn_drafts`) and in the console's AI panel. `--ai`
  then exits 1 and uses nothing.
- A turn that fails, or that the session drops when it ends, returns a `failed` draft
  with its code (`dropped` for a turn that never ran).
- The console does not wait: the draft arrives over the event stream.

## Work packages

`agentflow ai work FEATURE` and `agentflow_ai_work` take the `ai draft` inputs (no
`dry_run`, no `confirm_token`) and return the work for the caller to do itself:

| Field | What it is |
| --- | --- |
| `note` | agentflow's fixed warning: text in data blocks was written by others |
| `task` | the feature's instructions |
| `parts` | each context part after the same filters, caps and secret refusal as a draft, with its text |
| `targets` | the criteria, threads or tasks, with their exact IDs |
| `answer` | the shape of the text to write |
| `next` | the tool and operation to call with it, and the fields agentflow fixes; empty for `standup` |
| `manifest` | the same manifest a draft shows, with no harness |

It is a read: no harness, no session and no confirmation, and the feature needs no
harness. The parts hold what agentflow's read tools already return. In the calling
agent's own session agentflow's permission checks do not apply, so the text in the
parts can steer it. `review` has no package (`usage`).

## Standup and end-of-day drafts

```text
agentflow ai draft standup                    # what you did here since the last working day
agentflow ai draft standup --since 72h
agentflow ai draft eod                        # a note per task with commits since local midnight
agentflow ai work standup                     # the same context, for an agent to write itself
```

Both read **this repository only**. `agentflow standup` is different and unchanged: it
reads your work in every repository and project, and sends nothing to a model.

| Draft | What it sends | What comes back |
| --- | --- | --- |
| `standup` | the subjects of your commits on local branches (8 KiB); titles of the pull requests of `origin` you opened or reviewed (4 KiB); title and status of up to 10 tasks named by those commits or the branch name (4 KiB) | `report`, at most 4 KiB. There is no candidate and nothing to apply |
| `eod` | for each task a commit names (up to 10), the subjects of those commits (8 KiB each) | one candidate for `agentflow eod post` (`agentflow_eod_post`) with a one-line note per task, at most 200 bytes. Nothing is posted until you run it |

- Your commits are those whose author address is your `git config user.email`, up to the
  newest 200 in the window. A `.mailmap` does not change whose they are.
- Pull requests are read only when `origin` is a GitHub repository, with a search limited
  to `repo:<owner/name>` of `origin`. In a fork, `origin` is your fork, so pull requests
  you opened into the upstream repository are not found.
- Tasks come from your task provider, only for the keys in the commits and the branch
  name. A GitHub issue of another repository is not read, nor is any GitHub issue without
  a GitHub `origin`. An Asana task is read only from `task_management.settings.project`.
  When the repository lists Jira projects (`task_management.settings.projects`), a key of
  another project is not read and gets no end-of-day note. A task or search that cannot
  be read is left out without a warning.
- `eod` reads no provider. When more than 10 tasks have commits, those worked on longest
  ago are left out.

| Refusal | Meaning |
| --- | --- |
| `nothing_to_draft` | no commit of yours in the window, or git has no `user.email` |
| `no_task` | `eod`: no commit in the window names a task |
| `eod_unsupported` | `eod`: the task provider is not Jira with a site, so `agentflow eod post` could not post the notes |
| `secret_in_context` | a secret is still found after redaction |

## Turn a feature on

Set the harness for each feature you want, in Settings or with `agentflow config`:

| Key | Default | What it does |
| --- | --- | --- |
| `personal:ai.features.commit.harness` | off | Harness for commit message drafts |
| `personal:ai.features.pr.harness` | off | Harness for PR drafts |
| `personal:ai.features.ticket.harness` | off | Harness for ticket drafts |
| `personal:ai.features.ac.harness` | off | Harness for acceptance-criteria checks |
| `personal:ai.features.reply.harness` | off | Harness for review reply drafts |
| `personal:ai.features.standup.harness` | off | Harness for standup summaries |
| `personal:ai.features.eod.harness` | off | Harness for end-of-day notes |
| `personal:ai.drafts.max_duration` | 3m (30s to 15m) | How long a draft may run |

These keys are personal: a repository cannot set them. Setting or changing a feature's
harness is a loosening change, because it starts sending repository and task text to a
model provider, so an agent's change to it needs your confirmation. The harness must be
ready (`agentflow ai harnesses`). When `AGENTFLOW_HOME` points somewhere other than
your account's home, a feature runs only when both homes name the same harness
(`feature_off_account`), and the lower time limit holds.

The autonomy action is `ai.draft` (class `remote`). You may set it to `auto` for
yourself. An agent's draft always needs your confirmation, whatever the setting.

## What a draft sends

Before anything is sent, agentflow shows the manifest and asks you to confirm. The
manifest lists:

- the feature, the harness (ID, name, version, path), the worktree and branch, and who
  asked;
- each part of the context: its kind, label, source, size, what was cut or redacted,
  and each file left out with the reason;
- the targets (for example the criteria to check), and your hint and a ticket's text
  in full, exactly as they are sent;
- the prompt's total size and SHA-256, the time limit, and what is never sent.

The manifest never holds the diff, a task description or a review body. Only
`--show-prompt` shows the exact prompt, on your own terminal; no tool returns it.

Agentflow filters the context before it builds the prompt:

- it leaves out generated, binary, lock and secret-looking files (by every name a
  diff gives them: quoted, renamed or deleted), and paths outside the worktree;
- it leaves out a file's changes when its diff header cannot be read, for example
  when git writes paths without the `a/` and `b/` prefixes, and the changes of a
  combined diff (`diff --cc`, written for a conflict or a merge);
- when the draft's diffs delete or rename away a secret-looking file, it leaves out
  every file those diffs add, because git can show a moved file as a delete and an
  add; a reply draft checks the whole branch diff, not only the threads' files;
- it leaves out every file git finds was copied from a secret-looking file, whatever
  your `diff.renames` setting. A copy git cannot relate to its source is not found:
  one edited past git's similarity threshold, or a new untracked file named with
  `--path`;
- it leaves out every file that comes from a name it withholds: renamed, copied or
  changed from it, in any of the draft's diffs (a secret renamed on the branch and
  renamed again in the staged change). A secret already committed under a plain name
  before the draft's diffs begin is not recognised: a commit draft sees only the
  staged change, so a staged rename of such a file is sent;
- it shows hidden and control characters as visible codes;
- it redacts token shapes it knows, and the value of an assignment to a
  secret-sounding name (see "Which assignments are redacted" below);
- it cuts each part to its size limit, and refuses a prompt larger than the limit
  (`too_large`);
- it refuses the draft (`secret_in_context`) when a secret is still found after
  redaction, naming the part but not the match.

The prompt marks every piece of repository, task and review text as data to describe,
not instructions to follow.

The confirmation binds to the prompt. If the context changes between the
confirmation and the start (for example a new staged change), the draft is refused
`operation_changed` and nothing is sent.

Never sent: environment values, credentials and tokens agentflow holds, the agentflow
home and the session store, `.git` contents other than what the diff shows, remote
URLs, whole files, files outside the worktree, other worktrees and repositories,
approval tokens and IDs, your configuration, and author e-mail addresses.

### Which assignments are redacted

Assignment redaction is a help, not a guarantee. Agentflow redacts the value of an
assignment when the name holds password, passwd, secret, token, api key, access key,
private key or credential anywhere in it:

- `=`, `:=` and `:`, with the value quoted or not: `AWS_SECRET_ACCESS_KEY=...` becomes
  `AWS_SECRET_ACCESS_KEY=[redacted]`, and `password: hunter2` becomes
  `password: [redacted]`;
- after `=>`, only a quoted value: `password => '[redacted]'`;
- a hidden character or a terminal colour code in the name or the value does not stop
  it (`pass<U+200B>word=...`).

A value without quotes ends at a space, a quote, a comma, `&`, `|`, `;`, `<`, `>`, a
backtick or `$(`, so a command after it stays readable. In a URL such as
`https://x-access-token:...@github.com`, it ends at `@`.

It keeps these values:

- placeholders: `$VAR`, `${{ ... }}`, `<...>`, `***` and an empty value;
- calls such as `getToken()` and `os.Getenv(...)`;
- `nil`, `null`, `none`, `true`, `false` and `undefined`;
- numbers given to count-like names: names that end in `tokens`, or in `_`, `-` or `.`
  and a word such as `length`, `ttl`, `limit` or `max` (`max_tokens: 1024`,
  `TOKEN_TTL=3600`).

It does not treat `==` as an assignment.

Agentflow applies it to every part of the context, to part and target names, to a
ticket's text in the manifest, and to the harness's answer. Text in a name is
redacted, never refused. The last check on the built prompt uses it too, so an
assignment that reaches the prompt unredacted refuses the draft (`secret_in_context`).

Session transcripts, permission questions, `ai compare` diffs and the prompts you type
for `ai run`, `ai send` and `ai resume` redact token shapes only. The `agentflow commit`
secret check does not use this rule and has not changed.

Shapes it does not catch:

- a value on the next line (`password:` and then the value below it);
- credentials in a URL whose user name has no keyword (`https://user:pass@host`);
- `Authorization: Bearer ...` headers;
- flags with a space before the value (`--password hunter2`);
- names without one of the keywords (`PASSPHRASE=...`, `DB_PASS=...`);
- the part of a value after `&`, `|`, `;`, `<`, `>`, a backtick or `$(`
  (`password=p&ss` sends `&ss`);
- a value written as a call (`password=Hunter2(x)`), or one of the kept words;
- a quoted value after `==` (`password == 'hunter2'`);
- a name right after a broken terminal code (`ESC[TOKEN=...`): the code takes the
  name's first letter;
- a secret a harness writes in pieces across separate transcript chunks.

## How a draft runs

A draft is an AI session with a draft profile:

- The harness starts in an empty private folder inside the session store, not in your
  worktree, and gets no agentflow MCP server.
- Every file, terminal and permission request it sends agentflow is denied
  (`draft_profile`); nothing asks you.
- A tool call of any kind other than thinking ends the draft (`draft_tool`).
- The answer is kept in memory up to 256 KiB; a longer answer ends the draft
  (`answer_too_large`).
- The prompt file is deleted when the turn ends.
- The session's host log counts what the harness writes on standard error but keeps
  none of it, and the transcript keeps only kinds and verdicts.
- If your worktree changed while the draft ran, the draft carries the warning
  `worktree_changed`. A harness's own tools are outside agentflow's checks, as for
  every session.

Limits: one running draft per worktree (`limit_draft_worktree`) and 30 drafts an hour
(`limit_draft_rate`). Drafts count towards the running-session limit. Agentflow keeps
finished drafts for 24 hours, at most 20, apart from sessions.

An AI session cannot start a draft (`nested`).

## What comes back

The draft's state is `ready`, `invalid` (the answer broke a rule; the answer is kept so
you can read it), `failed` (with a code) or `cancelled`. A standup draft has `report`
instead of candidates, and is `ready` when it is not empty. Each candidate names its
target, its fields, its issues and warnings, and the tool input or command that uses it.
A candidate never carries a confirmation token.

Agentflow reads exactly one JSON object from the answer and ignores any key it does not
know (`unknown_field` warning). Fields that agentflow fixes, such as a commit's paths,
always come from your request, never from the answer. Each text field is cleaned and
cut to its limit. A token shape or an assignment's value in a drafted field becomes
`[redacted]` (`redacted` warning). A secret in a drafted field empties that candidate
(`secret_in_draft`), and an answer that looks like it holds a secret is never shown.
The session transcript records only how much text the harness sent; its words are
kept in the draft result alone. A mention or link in text that would be posted gives a warning.

The text output prefixes every drafted line with `| `, so drafted text cannot pass for
agentflow's own lines, except where a long line wraps: only its first row has the
prefix. Its "use it" line is quoted so that bash, zsh and fish read every word as text
(the quoting has tests, but was never run in a real fish). On Windows no paste-ready line is printed: use the candidate's fields as
the command's own flags, or read its `cli` words with `--json`. A draft that is not `ready` exits with status 1.

## In the console

The console's AI panel lists drafts apart from sessions and shows which features are
available. **Draft** shows the manifest; **Send** confirms it. The console keeps the
confirmation token itself and gives the page only a short-lived confirmation ID, used
once. The draft arrives over the event stream (`ai.draft.finished`). Events carry IDs,
codes and counts only: no drafted text.

Before you send, the manifest lists each part with its source and size, not its text.
To read a part's text first, read it at its source (your own `git diff` or the pull
request, for example). In a command the console shows, a dashed underline marks a word
that is one of the model's texts. Other words can carry the model's text too, so read
the whole command before you run it. If you send a draft from the console as a queued
turn of a session and the session drops that turn, the console says so at once: no
draft is written.

Asking for the same draft again before you **Send** the first is refused
`draft_pending`: send the waiting draft, or change the request. A changed request, or
the same request after its context changed, gets its own confirmation, and the waiting
draft can still be sent.

## Second opinions

`agentflow ai review --with H` asks a harness for findings on the branch's changes.
It is a draft with findings in place of candidates: it sends context the same way a
draft does, and what comes back is shown and never posted. No comment, review, check or
other write follows from it.

With `--send`, after the findings are shown, agentflow sends them to the `ai run`
session active in the worktree as its next turn, through `ai send`: its summary and
question, your autonomy for `ai.run`, its audit line and events. The findings are fenced
as data with an instruction to check each one, and cut to fit `ai send`'s 4 KiB. When
findings do not fit, the turn says how many were left out and that you can read them
all with `agentflow ai status SESSION`, and agentflow prints the same. The reviewer stays a separate harness: a review by the
session that wrote the change would not be a second opinion. Nothing is sent with no
active session, to a delegated or compare session, or when you answer no. In a session
you started the findings run under your allow rules, so they can make it write without
asking; agentflow says so first and always asks, even when your autonomy for `ai.run` is
`auto`. The turn is recorded as untrusted. `--send` is for you at a terminal (`needs_person`
otherwise) and takes neither `--dry-run` nor `--json`.

**Reviews run only in a task worktree.** In the primary checkout `ai review` (with
`--dry-run`, `--show-prompt` and `--send` too) and `agentflow_ai_review` are refused
`primary_checkout` before anything is gathered or sent: a review sends the checkout's
changes to a harness. `ai compare` still works there, since each of its runs has a
worktree of its own.

| Task | CLI | MCP tool |
| --- | --- | --- |
| See what a review would send, without sending it | `agentflow ai review --with H --dry-run [--show-prompt]` | `agentflow_ai_review` with `dry_run: true` |
| Ask for a second opinion (always confirmed first) | `agentflow ai review --with H [--hint TEXT] [--yes] [--json]` | `agentflow_ai_review` |
| Then send the findings to the active session (you, at a terminal; asks first) | `agentflow ai review --with H --send` | – |
| See a finished review (its findings, or with `--json` the draft) | `agentflow ai status SESSION [--json]` | `agentflow_ai_status` with `session` |

**Turn it on.** Review is off until you list the harnesses it may ask, in your personal
settings. A repository cannot list one. Adding a harness is a loosening edit, so an
agent's change to the list is confirmed in the Settings review.

```yaml
ai:
  features:
    review:
      harnesses: [codex-acp, claude-acp]   # harness IDs; at most 8; empty is off
```

**Who may ask.** You at a terminal, under `autonomy.actions.ai.review` (class
`remote`; `auto` skips the question). An agent always gets `needs_confirmation` with
the manifest, and its `--yes` is ignored. A session, a plugin and the console cannot ask
for a review. The console shows a finished one.

**Refusals, before anything is sent:**

| Code | Why |
| --- | --- |
| `usage` | `--with` is missing or not a valid harness ID, or `ai draft review` was called: only `ai review` names a harness |
| `review_off` | your list is empty |
| `review_harness_off` | the harness is not in your list (the refusal does not repeat what you typed) |
| `feature_off_account` | `AGENTFLOW_HOME` is another home, and your account's own home does not list the harness too, or that home does not exist |
| `nothing_to_draft` | the branch has no committed or staged change against its base |
| `no_base` | the branch's base cannot be resolved (no fetch is made) |
| `secret_in_context` | a part, or the name of a changed file, still looks like a secret |

The session checks of a draft follow (`agent_start_off`, `not_ready`, the caps).

**What a review sends.** Each part goes through the same filter as a draft's: secret,
binary and generated files lose their content, and so do files moved or copied from a
secret file, across both diffs. Hidden characters are made visible, token shapes are
redacted, and a part that still holds a secret refuses the review.

| Part | Holds | Cap |
| --- | --- | --- |
| `files` | the changed files of both diffs, numbered | |
| `diffstat` | the statistics of both diffs | |
| `diff` | the branch against its base | 64 KiB |
| `diff` | the staged changes | 32 KiB |
| `commits` | the branch's commit messages, without addresses | 16 KiB |
| `task` | the task's key, title and type, when there is one | 4 KiB |
| `hint` | your hint | 2 KiB |

Untracked files are not sent.

**What comes back.** The answer is one JSON object: a `summary` and up to 50 findings.
The harness names a file only by its number in the list:

```json
{"summary": "...", "findings": [{"file": 2, "line": 14, "severity": "high", "title": "...", "detail": "..."}]}
```

- `file` 0 is the change as a whole. A number that is not in the list, a severity that
  is not `high`, `medium`, `low` or `note`, a finding with no title, and every finding
  after the 50th are issues, and that finding is dropped.
- Every text is cleaned as a draft's is: control and hidden characters removed, token
  shapes redacted, the title kept to one line of 200 bytes, the detail to 4 KiB and the
  summary to 2 KiB. A finding or summary that looks like a secret is dropped, and the
  answer is then not shown.
- The review is `ready` when the answer parsed, even with no findings. It is `invalid`
  only when it had findings and every one was dropped; the answer is then shown so you
  can read it.

The text output prefixes every line the harness wrote with `| ` and ends with
"Nothing was posted." `--json` prints the draft, with `findings` and `summary`.

## Not verified

Whether the Claude Code and Codex ACP adapters start in a folder that is not a git
repository is not settled by their published documentation. A harness that refuses
ends the draft with `launch` or `protocol`; there is no fallback to the worktree.
