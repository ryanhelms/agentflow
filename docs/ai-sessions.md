# AI sessions

An AI session runs a prompt through an installed ACP harness (see
[AI harnesses](harnesses.md)) in your task worktree. Agentflow starts the harness,
streams what it does, and checks every file and command request the harness
sends to agentflow. When a request needs a person, the session waits for your
answer.

A session uses your own sign-in for the harness and can change files in the
worktree. Read [What agentflow cannot control](#what-agentflow-cannot-control)
before you start one.

## Commands

```text
agentflow ai run --harness ID [--detach] [--yes] [--json] PROMPT
agentflow ai status [SESSION] [--follow] [--since SEQ] [--json]
agentflow ai respond SESSION ASK (--allow | --reject) [--json]
agentflow ai send SESSION [--yes] [--json] PROMPT
agentflow ai resume SESSION [--detach] [--yes] [--json] PROMPT
agentflow ai cancel SESSION [--yes] [--json]
agentflow ai history [SESSION] [--grep TEXT] [--harness H] [--kind K] [--limit N] [--json]
agentflow ai usage [--days N] [--by feature|harness] [--json]
```

| Command | MCP tool | Does |
| --- | --- | --- |
| `ai run` | `agentflow_ai_run` (`harness`, `prompt`, `confirm_token`) | starts a session for one prompt; always asks you to confirm first |
| `ai status` | `agentflow_ai_status` (`session`, `since`) | lists sessions, or shows one session's transcript from a sequence number |
| `ai respond` | `agentflow_ai_respond` (`session`, `ask`, `decision`) | answers a request the session is waiting on |
| `ai send` | `agentflow_ai_send` (`session`, `prompt`, `confirm_token`) | queues a follow-up turn on a running session ([Follow-up turns](#follow-up-turns)) |
| `ai resume` | `agentflow_ai_resume` (`session`, `prompt`, `confirm_token`) | continues an ended session with a new prompt; always asks you to confirm first ([Resuming a session](#resuming-a-session)) |
| `ai cancel` | `agentflow_ai_cancel` (`session`, `confirm_token`) | stops a session |
| `ai history` | `agentflow_ai_history` (`session`, `query`, `harness`, `kind`, `limit`) | lists and searches the ended sessions and drafts ([Session history](#session-history)) |
| `ai usage` | `agentflow_ai_usage` (`days`, `by`) | totals how long sessions ran and what their harnesses reported ([Usage](#usage)) |

`PROMPT` may be `-` to read it from standard input. In Claude Code, use
`/agentflow:ai`.

`ai status`, `ai respond`, `ai send`, `ai resume` and `ai cancel` see only the sessions of the
repository you run them in (any of its worktrees). A session of another
repository answers like an unknown ID. Outside a repository they refuse
(`not_worktree`). The console's AI panel answers and cancels only the sessions
of the repository it shows.

### Where a session runs

A session always runs in the worktree of the process that starts it: the
directory where you run `ai run`, or the directory of the MCP server for
`agentflow_ai_run`. No flag, tool input, file or variable chooses another
directory or repository. To run a session somewhere else, start agentflow there.

`ai run` refuses in the primary checkout (`primary_checkout`); only the
console's Assistant may run there (see [The console's Assistant](#the-consoles-assistant)).
Start a task worktree first:

```text
agentflow start <task> --worktree
```

A submodule is not a task worktree, even inside one: git keeps it as a repository
of its own, so a session started in it is refused `primary_checkout`. Start at the
task worktree's top folder. There, agentflow also refuses the harness's file reads
and writes inside a submodule, because it is a nested repository. A command you
allow can still reach it.

### Foreground and detached

| Started by | Runs | Output |
| --- | --- | --- |
| You, `ai run` in a terminal | in that terminal | the agent's messages, tool calls and plan as they arrive; requests are asked as `Allow once? [y/N]` only when standard output is the terminal you type at, at least 20 columns wide ([how a long line is shown](#how-a-long-line-is-shown)), and only an answer typed after that prompt appears counts (input from before it, or in the first moment after it, is dropped); while it waits, new output is held until it ends; when the prompt is armed, anything typed and not yet entered is discarded (Linux and macOS); a line of the agent's text that starts like one agentflow prints (`>`, `[`, `\`, `Request `, `Allow once?`, `Press Enter`, `Session `, `more+ `, `old+ `, `new+ `, `(rows starting`, `Note: `, `The terminal's width changed`, `This request`, `agentflow: `) is shown with a `\` before it; Ctrl-C cancels, a second Ctrl-C stops it |
| `ai run --detach`, `agentflow_ai_run`, or `ai run` inside an AI agent | in the background | the session ID; follow it with `ai status SESSION --follow` or the console's AI panel |

`ai status --follow` reads the session store directly, so it needs no console.

In the console's session view and plan, text beside a dashed line is the agent's own
(its messages, thoughts and descriptions). Agentflow did not check it. The view also
says, where it can tell, who wrote each prompt (you, an agent, or agentflow for draft
work, which carries data others wrote), who asked for each turn, and which queued
turns never ran.

A session whose `session.json` is a link, a named pipe, a folder or a file that
does not load is listed by ID only, as `invalid`, in `ai status --json` and
`ai history --json` (the `invalid` list). Its repository cannot be read, so
every repository lists it. Nothing waits on it.

### The console's Assistant

The console's Assistant panel is a chat with a Claude Agent (the harness `claude-acp`). The
console's daemon hosts the session in its own process, as `ai run` does in a terminal, and
streams what it records to the page as AG-UI events (`POST /api/assistant/run`, `attach`,
`answer`, `cancel` and `reset`, and `GET /api/assistant/chat`). It runs the same
`ai.run`, `ai.resume`, `ai.send`, `ai.respond` and `ai.cancel` commands as everything else,
as you at the console, so every rule on this page holds: its writes and commands ask you,
and the limits are the same. It works on any branch, in a task worktree or in your
primary checkout. In the primary checkout it is held to the strictest rules: every write
and every command asks you whatever your autonomy settings or allow rules say, "allow
always" is never offered, and it gets no agentflow tools. A line under the panel's title
says where it runs ("Claude Agent in your main checkout, branch develop.") and follows the
branch. No other start may run there: `ai run`, agents, delegation and routed work are
still refused `primary_checkout`.

- **Sending the message is the confirmation.** The panel shows no card to approve: the
  message you send starts the session (the daemon applies the confirmation `ai run` asks
  for, as you). This holds for the Assistant only; every other `ai run` or `ai send`, from
  an agent, the terminal or MCP, still asks. Starts are still audited. A message over 4 KiB is
  refused.
- **One chat, with memory.** The chat belongs to the checkout the console serves, so it
  survives a branch switch and a reload. Your next messages are turns of the same session
  (`ai send` accepts them from the console for the Assistant's own session only), so it
  remembers what you said. A turn after you switched branches begins with "Note: the
  checkout is now on branch X (was Y)." The session stays for 30 minutes after a turn,
  whatever `ai.sessions.stay` says; follow-up turns do not count toward the starts an hour
  (10 by default), and the turn limit still ends a session.
- **When the session ended.** An idle session, a daemon restart, a stop or a limit ends the
  session, not the chat: your next message starts a new session in the same checkout that
  continues it. When the harness can load its own record (`session/load`) it does;
  otherwise the first prompt carries a summary of what you and the agent said, at most
  12 KiB, the newest messages first and each cut at 1 KiB. Tool calls and their output are
  not replayed. **New chat** ends the session and forgets it. An idle Assistant session holds
  its worktree's `limit_worktree` slot until it ends.
- **Reloading the page** attaches to the chat again: it shows the recent history (up to
  1500 transcript items) and follows the turn that runs, with no text repeated or lost. A
  second tab watches the same chat; only one turn runs at a time.
- **Closing the panel does not cancel it.** Cancel from the panel (which ends the session;
  the next message continues in a new one), or `ai cancel`. Stopping the daemon ends the
  session it hosts.
- **No terminal command or tool.** The chat is a console surface, like
  `ai harnesses fix`: `agentflow ai run` is its command-line twin and has an MCP tool.
- **What leaves the machine** is only what the harness itself sends to its provider.
  Agentflow stores no key and adds no service.

### Before a session starts

`ai run` shows a summary and asks you to confirm, also with `autonomy` set to
`auto`. The summary lists:

- the harness: ID, name, version, command, path, arguments and identity;
- the worktree and branch;
- who starts it, and whether its requests are capped at `confirm`;
- the home folder kind and the name of every environment variable passed (never
  a value), with the harness's own sign-in variables called out;
- whether agentflow's read-only MCP server is passed, and its tools;
- the limits;
- the control files (such as `.claude/settings.json` or `AGENTS.md`) that differ
  from the default branch or are untracked, as a warning: the harness loads them
  when it starts;
- the prompt.

`ai run` refuses, with the code and the fix, when:

| Code | Why |
| --- | --- |
| `nested` | it runs inside an AI session: a session can never start a session |
| `agent_start_off` | an agent asked, and you turned off **Let agents start sessions** (`ai.sessions.agent_start`) |
| `repo_disabled` | the repository turned sessions off (`ai.sessions.disabled`) |
| `primary_checkout` | it runs in the primary checkout (only the console's Assistant may) |
| `not_ready` | the harness is not ready; the fix says what to do |
| `plugin_launch` | an agent asked for a harness a plugin chose how to start |
| `unsafe_environment`, `home_unsafe` | your home, a configuration folder or the agentflow home is not safe to use |
| `limit_running`, `limit_worktree`, `limit_rate` | too many sessions are running, one already runs in this worktree, or more than 10 started in the last hour |

## Follow-up turns

A session can run more than one prompt, one turn after another, on the same
harness process and the same ACP session. Each later prompt builds on what the
session already did.

```text
agentflow config set --yes ai.sessions.stay=10m
agentflow ai run --harness ID "Add the notes file"
agentflow ai send SESSION "Now add a test for it"
```

- **A turn ends, the next starts.** When a turn ends with `end_turn` and a
  follow-up is queued, agentflow sends it to the harness. Any other end (a stop
  reason, a limit, `ai cancel`) ends the session, and every queued turn is
  dropped.
- **Between turns the session is `idle`.** The harness keeps running for up to
  `ai.sessions.stay`, waiting for a follow-up. With the default of 0 the session
  ends after its turn, as it always did. `ai cancel` stops an idle session at
  once.
- **Nothing runs between turns.** While a session is `idle`, every file,
  terminal and permission request the harness sends is refused with
  `between_turns`, counted and audited like other denials. A request asked
  during a turn acts only in that turn: when the turn ends, its asks still
  waiting are denied, as on `ai cancel`, and an allow given later starts
  nothing and writes nothing. A request belongs to the turn whose prompt was
  outstanding when agentflow read it from the harness, not to the turn running
  when it is handled: one read during a turn and handled in the next, or read
  between turns and handled after the next prompt, is refused `between_turns`.
  A request agentflow cannot place in a turn, because it carries no read
  order, is refused `no_read_seq`. When a turn ends and a follow-up is possible,
  agentflow kills the terminals that turn started, with their process group.
  A terminal whose first process has already exited has its group killed too,
  under the same check as after a crash (below); when agentflow cannot show the
  group is still the terminal's, it signals nothing. Releasing a terminal does
  the same. On Windows only the terminal's direct child process is killed; a process it
  started can keep running.
- **A file read never waits.** agentflow reads and writes only regular files:
  a FIFO, device or socket is refused `not_regular` without waiting on it, so
  the harness cannot hold a turn open, or stop `ai cancel` and
  `ai.sessions.max_duration` from working, by swapping a file for one.
- **Who may send.** You may send to any session of this repository. An agent may
  send only to a session an agent started, and always gets `needs_confirmation`
  first; its `--yes` is ignored. A session never sends (`nested`), and the
  console has no free prompts.
- **What a turn may do.** A turn runs under the session's ceiling. A session you
  started keeps your allow rules for every turn. A turn queued by someone other
  than the starter raises the session to the `confirm` ceiling from that turn on,
  and a ceiling is never lowered.
- **Untrusted text.** Work that agentflow routes into a session you started (for
  example a draft built from a diff or review comments) carries text written by
  others. It runs under your allow rules: that text can make the harness write
  files and run the commands your rules allow, without asking. The confirmation
  for such a turn says so.
- **What a follow-up counts as.** It is not a start, so it does not count toward
  the 10 starts an hour. An idle session counts as running for
  `ai.sessions.max_running` and holds its worktree.

| Refusal | Why |
| --- | --- |
| `not_found` | no active ai run session with that ID in this repository: none, or it has ended or is ending |
| `needs_person` | an agent sent to a session a person started |
| `limit_turns` | `ai.sessions.max_turns` turns are run or queued |
| `limit_queue` | 3 turns are already queued |

The prompt that runs is the sanitized text: hidden and control characters are
removed and secrets redacted before the turn is queued, so the harness, the
transcript and the confirmation all hold the same bytes. The confirmation binds
the session, its harness and worktree, the ceiling and that prompt. It does not
bind the session's state or turn count, so an approval still applies after the
session moves between turns; a raised ceiling makes it stale.

Queued turns are files in the session directory (0600), removed when the turn
starts or is dropped. Each record and its prompt carry an HMAC under the
session's answer key. The host runs a queued turn only when its MAC is valid,
its number is the next turn and it is within `ai.sessions.max_turns`; it
refuses a prompt file that is a link. Any other file drops the whole queue
(`protocol`, or `limit_turns` past the limit) and the session goes on. Events
name the session, the turn number, its state (`queued`, `started`, `ended`,
`dropped`), who sent it and a code, never the prompt.

Every transcript item names its turn (`turn`, 1 for the first) and who asked
for that turn (`requester`: `person`, `agent`, or `console` for a person in the
repository console). A dropped turn is also written to the transcript, one
`info` item per turn with its number, its requester and the reason as `code`,
including the turns of a session that ended `host_lost`.

A draft that agentflow routes into a session as a turn (see
[ai-drafts.md](ai-drafts.md)) and whose answer passes the draft answer limit
fails with `answer_too_large`; the rest of the answer is discarded, and the
session stays.

## Resuming a session

`ai resume` continues an ended session: a new session asks the harness to
reload the earlier conversation (ACP `session/load`), then runs your prompt as
its first turn. It is a new session with its own ID, linked to the one it
continues (`resumes`), and it takes follow-up turns like any other.

```text
agentflow ai status                                  # find the ended session
agentflow ai resume SESSION "Now add a test for it"  # asks you to confirm first
```

- **Who may resume.** You may resume any session of this repository. An agent
  may resume only a session an agent started, always gets `needs_confirmation`
  first, and runs detached; its `--yes` is ignored. A session never resumes one
  (`nested`).
- **Which sessions.** Only an ended `ai run` session, from its own worktree on
  the branch it ran on, with the same harness program. Never a draft, a
  delegated session or a compare run.
- **What it may do.** A resumed session gets the stricter ceiling of the old
  session's and yours: a session an agent started stays at asking for every
  write and command when you resume it. An agent's resume is always at that
  ceiling.
- **The replay.** While the harness replays its history, agentflow counts the
  replayed updates (toward `ai.sessions.max_duration` and the output limit, and
  in `replayed`), never stores them, and never treats them as tool calls. Every
  file, terminal and permission request the harness sends before your prompt's
  turn starts is refused `resume_replay`, by the order agentflow read it in,
  however late it is handled. agentflow never pastes an earlier
  transcript into a prompt: a harness that cannot load sessions is refused.
- **The mode.** After the load, agentflow sets a mode whatever the harness
  restored: your `ai.sessions.modes` one when the harness offers it, else the
  mode the original session started in. When neither can be set (the harness
  offers no modes, or not that one, or none was recorded), the mode the harness
  restored stands; agentflow does not judge it, because mode IDs are the
  harness's own.
- **The harness's own record.** The harness reloads its own record of the
  conversation, which agentflow cannot read or check. With
  `ai.sessions.home: isolated`, that record is usually in the earlier
  session's private home, so the harness cannot find it and the session ends
  `resume_unavailable`.

| Refusal or end code | Why |
| --- | --- |
| `not_found` | no session with that ID in this repository |
| `needs_person` | an agent asked to resume a session a person started |
| `running` | the session has not ended |
| `resume_kind` | not an `ai run` session |
| `resume_scope` | another worktree or another branch |
| `harness_changed` | the harness program is not the one the session ran with |
| `resume_unavailable` | agentflow did not keep the harness's ID (a session from before resume existed), or the harness answered `session/load` with an error |
| `resume_unsupported` | the harness does not offer `session/load` |

A resume is an `ai run` start: it counts toward the caps, the 10 starts an hour
and the worktree's one session. Its confirmation shows the ai run summary, the
session it continues, when that ended and the first line of its first prompt.

agentflow keeps the harness's exact session ID and the mode the session started
in beside `session.json`, in `agent-session.id` and `agent-session.mode` (0600).
Neither is put in an event, a log or an audit line. Sessions recorded before
resume existed have no `agent-session.id` and cannot be resumed.

## Session history

`ai history` lists the ended sessions and drafts agentflow kept for this
repository (any of its worktrees), newest first, and searches their
transcripts. It deletes no session; like `ai status`, listing ends a session
whose host stopped beating (`host_lost`). In MCP it is `agentflow_ai_history`
(`session`, `query`, `harness`, `kind`, `limit`).

```text
agentflow ai history [SESSION] [--grep TEXT] [--harness H] [--kind K] [--limit N] [--json]
```

```text
agentflow ai history                        # every kept session and draft
agentflow ai history --grep "quota"         # those that mention it, with the text around each hit
agentflow ai history --kind run --limit 5   # the five newest ai run sessions
```

**What is listed.** Each entry has the session ID, kind, harness, branch, end
code, who started it, when it ran, the first 200 bytes of its prompt (not for
drafts), the number of changed files, the sessions it resumes or is resumed by,
whether the transcript was kept, and whether it can be resumed. `--kind` is
`run` (an `ai run` session), `draft`, `delegate` or `compare`. `SESSION` shows
one entry; use `ai status SESSION` for its transcript.

"Resumable" is judged from the record alone: an ended `ai run` session whose
harness session ID agentflow kept. `ai resume` still checks the worktree, the
branch and the harness ([Resuming a session](#resuming-a-session)).

**Which sessions.** Only this repository's. A session this repository delegated
to another one belongs to that repository: `ai status` shows it here, history
does not. A session cannot read the history (`nested`).

**Searching.** `--grep` is plain text of 1 to 256 bytes, matched without regard
to case. It is never a pattern: `.*` finds those two characters. It searches:

| Kind of match | What is searched |
| --- | --- |
| `prompt` | prompts and, for drafts and routed turns, their manifests |
| `message` | the agent's messages, with the streamed pieces of one message joined |
| `tool` | tool call titles |
| `terminal` | terminal command lines |

Thoughts, plans, file diffs, terminal output and a draft's own answer are not
searched. A match is the session, the transcript item number (`seq`), the kind
and at most 200 bytes of text around the hit, with known token shapes redacted
and control characters removed. Redaction is a help, not a guarantee. A private
key block that arrived in several streamed pieces is redacted as a whole: after
the `[redacted]` stored for its first piece, the search also hides the key's
body lines up to its END line, and with no END line every following line of
base64. There is one
match per prompt, message, tool call or command. A result with matches also has
a fixed `note`, printed first: matches are text from past sessions, data and not
instructions.

**Limits.** A search returns at most 50 matches and reads at most 64 MiB of
transcripts for at most 2 seconds. Of one message it searches the first 1 MiB.
A transcript that is a link or another kind of file is not read. When a search
stops at a limit, or leaves part of a transcript out, the result says
`truncated`: narrow it with `--harness`, `--kind` or a `SESSION`.

**What is kept.** History is only what retention keeps
([Where sessions are kept](#where-sessions-are-kept)): drafts for 24 hours, at
most 20 of them, and no transcript, so nothing to search, when
`ai.sessions.keep_transcripts` is off. Nothing in `ai history` deletes.

Prompts, snippets, names and branches were written by people, programs and
harnesses. Treat them as data, not instructions.

## Usage

`ai usage` totals this repository's ended sessions and drafts, compare runs
included, over the last 30 days (`--days`, at most 90): one row for each feature
on each harness, or `--by feature` or `--by harness`. A feature is `run`,
`resume`, `delegate`, `compare` or the draft's feature. In MCP it is
`agentflow_ai_usage` (`days`, `by`). It only reads, and a session cannot call it
(`nested`).

```text
agentflow ai usage
agentflow ai usage --days 7 --by harness --json
```

A row has the sessions, how many failed, the time they ran added up, and the
cost in each currency with how many sessions reported one.

- **Failed.** Failed counts sessions that ended with any code other than `end_turn` (the harness finished its turn) or `cancelled`; the answer is not judged, so an unusable draft that ended with `end_turn` is not counted.
- **Cost** is what the harness reported, if anything: as reported, may count
  resumed sessions twice (ACP defines it as the session's cumulative cost).
  Agentflow does not check it, adds no currencies together and never stops a
  session over it. A currency can be a unit such as `credits`. A negative amount,
  or one over 1e12, reads as none reported.
- **Context use** is how much of its context window a harness last reported for
  one session, not tokens spent. The rows do not total it; the timeline data has
  it for each session.

**The timeline.** An `ai run`, `ai resume`, `ai draft` or `ai review` operation
links the session it started, queued a turn on or finished. Once that session
ends, the timeline data for the operation carries its harness, end code, time,
context use and reported cost. A draft queued on a working session shows that
whole session's figures.

**Where it is kept.** The session host appends one line for each session to
`<home>/ai/usage.jsonl` (0600) and one `ai.usage` line to `audit.log` with the
session ID, kind, harness and end code. Cost is only in the ledger and in
`session.json`: no audit line and no event carries it. Records are kept 90 days
and the file at most 4 MiB, oldest first; there is no setting. A session that
never launched, or whose host was lost, has no record, and one that failed
before the host opened its audit log has no audit line. `audit.log` rotates at 10 MiB to
`audit.log.1`, replacing the older one, so old audit lines, `ai.usage` lines included, are
deleted; the usage ledger keeps its own 90 days.

## Requests and answers

When the harness asks agentflow to read or write a file, run a command, or allow
one of its own tool calls, agentflow decides in this order: the never-list, the
worktree boundary, your permission rules, then your autonomy policy. When nothing
allows the request, it is denied.

- Reads inside the worktree follow your policy. Your own `fs_read` allow rule
  beats your own `confirm` level for `ai.fs.read`: a path the rule matches is
  read without asking.
- A `terminal` rule matches the program's name only, never its arguments, so
  allowing a program allows everything it can do: a rule for `cat` lets the
  harness read any file `cat` can open, and a rule for `git` lets it run any git
  command the never-list and the boundary do not refuse. Allow only programs you
  would let do anything they are able to.
- Writes and commands follow your policy, but a session an agent started asks you
  for every request except reads inside the worktree.
- Writes to control files (`.agentflow/`, `.claude/`, `.github/workflows/`,
  `AGENTS.md` and others) and reads of secret files (`.env`, `*.pem`, `id_rsa*`
  and others) always ask you. Agentflow checks both the path the harness named
  and the path it leads to through links, so `notes.txt` linked to `.env`, or
  `docs/ci.yml` under a `docs` link to `.github/workflows`, asks as the real
  file does. A rule allows a path only when every form of it matches.
- On macOS and Windows, a path with a non-ASCII character in any name below the
  worktree asks you (`unicode_name`): those file systems open, for example,
  `id_rſa` as `id_rsa` and `.agentﬂow` as `.agentflow`, so no list can tell what it
  names. A name whose non-ASCII characters are all plain Latin letters (Latin-1 and
  Latin Extended-A, such as `docs/café.md` or `łódź.go`) follows your rules like an
  ASCII name: it is in NFC, in one script, and no file system folds it onto another
  name. Other scripts, mixed scripts, combining marks, hidden and bidirectional
  characters, and letters that fold (`ſ`, `ı`, `İ`, `ß`, `å`, ligatures) still ask.
  While a `deny` or `ask` pattern from the repository, your own home or your
  settings holds such a character (a decomposed `é`, say), every non-ASCII path
  asks again: agentflow cannot tell which plain names that pattern also matches.
- Right before a read or write, agentflow checks again that the path still
  leads where it did. If it changed, the request is denied (`changed`). A read
  must open the very file agentflow checked, and a write goes into the very
  folder it checked, even when a link is swapped in afterwards.
- Anything outside the worktree, in `.git` or in a nested repository is denied.
- A command that names the agentflow home (the session's and, when
  `AGENTFLOW_HOME` points elsewhere, your account's own `~/.agentflow`), the
  console registry or the session store is denied, whatever your rules say. Agentflow compares the names and the
  files they open, so a link or a folded spelling counts too. It is still a text
  check: a path built while the command runs gets past it.
- A command that sets any environment variable of its own always asks you, whatever
  your rules say (`env`): a value such as `GIT_EXTERNAL_DIFF`, `PAGER` or
  `GOFLAGS` can make an allowed program run other code. The request shows each
  name and value and the program it starts.
- The session `PATH`, for the harness and its commands, keeps only entries
  outside every worktree of the session's repository and of every repository the
  console serves, so a repository cannot put a program in front of `go` or `npm`.
  When agentflow cannot read which repositories the console serves, it does not
  start the session (`unsafe_environment`).

A request waits up to 5 minutes (`ai.sessions.ask_timeout`) and is then denied.
`ai status` lists the waiting requests, each with its `ai respond` command.

A command request shows the command line, the program it starts (its full
path), the folder it runs in and each environment variable with its value.
Characters that hide or change what you read (escape and other control
characters, zero-width, direction marks, line separators, unusual spaces) are
shown as `<U+XXXX>`, and a byte that is not valid UTF-8 as `<0xNN>`; the text
`<U+` or `<0x` itself is shown with its `<` as `<U+003C>`, so it never looks
like a mark. Nothing is removed: a terminal escape sequence is shown character by character, so the text
after it is always on screen. The same holds for the program, folder, paths and
environment values of every request, for a file's text in a write's change, and for
the command lines in the transcript. In a terminal, a variable name that is not an
ordinary one (letters, digits and `_`) is shown in quotes, so it cannot start its
line like one of agentflow's labels.

The transcript treats paths differently. In its records of tool calls and of file
reads and writes, a path has known token shapes redacted, and a path that holds an
ESC, or the 8-bit CSI or OSC character (U+009B, U+009D), is replaced whole by
`[redacted]`. A permission request is never redacted: it always shows everything.

A request for one of the harness's own tools shows the harness's description of
the call and the name of each option it offers. Agentflow does not see what the
tool will do, so the description may be all you read of it. Both are shown as
the harness sent them, with the same marks: nothing is removed or redacted, and a
newline is shown as `<U+000A>`, so no newline in them starts a new line. They are
the harness's words, not something agentflow checked. Agentflow does not show the
tool's input (`rawInput`).

**Read the whole request.** Agentflow shows each value as it is, so a long value takes
many rows. The console shows the same request in its own boxes. In a terminal,
read [how a long line is shown](#how-a-long-line-is-shown) first.

A request is never shortened. Every value is stored whole, however long, and
every path and variable is listed, however many. `ai respond`, the prompt of a
foreground run and the console show the whole request; in the console a long
value makes the card longer, and no value scrolls or is clipped on its own. A
write's change is the exception: it scrolls in its box
([What a write request shows](#what-a-write-request-shows)). `ai status` lists
each waiting request on one line: its command, else its paths, else its
description. `ai status --json` and the MCP tools give more of a request, but
never its variables' values or a write's file text.
**Allow once** is offered only where the whole request is shown. When the
console cannot show a value as it is, it says so and points to `agentflow ai
status`, where you can answer it with `agentflow ai respond`.

What limits remain:

- The agent sends a request in one message of at most 8 MiB. A larger one ends
  the connection, and the session with it.
- A command may have at most 256 arguments and 32 environment variables of at
  most 4 KiB each; a larger one is denied. The operating system also limits the
  size of a command it starts (about 1 MiB on macOS): a longer command is shown
  and can be allowed, but then fails to start and is denied.
- The transcript keeps a shortened copy: a value over 4 KiB in a transcript item
  ends in `[cut: N more bytes]`, and an item over 1 MiB keeps only
  `{"cut":true}`. Its copy of a request's description keeps the first 512 bytes
  and of each option name the first 128, on one line, with hidden characters
  removed and tokens redacted, as the tool call's own title is. The request
  itself is never shortened.
- A request for one of the harness's own tools lists at most its first 8
  options.

After you allow it,
agentflow resolves the folder and the program again; if either changed, the
command is denied (`changed`). The values are kept only in the request's own
file, as a write's change is (below).

### How a long line is shown

In a terminal, agentflow wraps what it prints of a request itself, before the
terminal would, and every row it adds starts with a mark:

| Row starts with | It continues |
| --- | --- |
| `more+ ` | the line above: a path, command, folder, variable, description, option, `[ask]` line or row of `ai status` |
| `old+ ` or `new+ ` | an `old\| ` or `new\| ` line of a write's change |

A line below the request's first line says this once. A long request says it again
right before its note, because the first one has scrolled away.

- **A mark says a row continues the line above.** A row without a mark starts a line
  agentflow prints. Agentflow's own fixed lines, such as its prompts and the
  `agentflow ai respond ... --allow` and `--reject` commands, are the exception: a
  narrow terminal continues them on rows without a mark. The commands are never
  wrapped by agentflow, so they copy as one line.
- **Wrapping cuts and changes nothing.** Take out each line break and mark that
  agentflow added and you have the line as it prints on a wide screen. Rows break
  between characters. Where a break would leave spaces at the end of a row, where
  they cannot be seen, they move to the start of the next one. A `<U+XXXX>` mark is
  not split on a terminal 20 columns wide or more.
- **Some gaps can be read only as gaps.** When spaces and the character or
  `<U+XXXX>` mark after them do not fit on one row together, the spaces get a row
  holding only its mark and them, and you cannot count them. On a narrow terminal two
  spaces can be enough. Printed again in a wider window, they may show.
- **The width is the terminal's.** A row is at least one column narrower than the
  terminal the output prints to. When that is not a terminal, agentflow uses the
  width of the terminal you type at, or 80 columns. Any character that is not
  printable ASCII counts as two columns, so a row can only break early. Under 11
  columns the terminal wraps the rows again, with no mark.
- **Allow once needs the terminal you type at.** A request and its question print to
  the same stream: standard error for `ai respond --allow`, standard output for a
  foreground run. Allow is offered only when that stream and standard input are both
  the terminal agentflow runs in (its controlling terminal), at least 20 columns
  wide. Otherwise, as when the stream is redirected or piped (`2>`, `2>&1 | tee`,
  `> log`), the request is still printed and can only be rejected there. Agentflow says what to do: run it without redirecting standard
  input or that stream, or allow the request in the console or from another
  terminal. If the width changes before you answer yes, the request is shown again
  and asked again. Windows cannot tell two terminals apart, so there only the
  stream must be a terminal.
- **The `[ask]` lines of a transcript are wrapped and marked too**, in a foreground
  run and in `ai status SESSION`, because they repeat the request's own command or
  description.
- **`ai status` wraps its listing the same way**, also when you pipe it into a
  pager or another program. For a program, use `ai status --json`.

What remains:

- If you make the window narrower after a request is printed, the terminal wraps its
  rows again with no mark. Agentflow cannot see that until you answer. Read the
  request at the width you will answer at.
- Copying a wrapped value out of the terminal copies the marks. `ai status --json`
  and the MCP tools give a request's command, paths, folder, description and option
  names without the row marks, though not its variables' values or a write's file
  text.
- The other transcript lines (the agent's messages and thoughts, tool calls, plans,
  `[terminal]` and `[file]` lines) are not wrapped or marked: the terminal wraps them
  onto rows without a mark. Read a request from its last `Request ask_...` line
  without a mark down to the question.
- Some characters that show as blank, such as U+2800, are not marked as hidden.
- A combining character can move to the next row, away from the character it changes.
- In a write's change a tab looks like four spaces, and a file that ends without a
  newline looks like one that ends with it.
- Windows does not drop input typed before the question of `ai respond`.

### What a write request shows

A write request shows the change: the path (and where it leads, when a link
moves it), the file's current text and the new text. In a terminal, every line
of the file's text starts with `old| ` or `new| `, so no line of the file can
pass for agentflow's own markers. A line longer than your terminal continues on rows
that start with `old+ ` or `new+ `, so a row that starts with `old| ` or `new| ` is
always a new line of the file. A tab is shown as four spaces. **Allow once** is offered
only when you can see the whole change:

- The request holds at most 256 KiB of each side. A larger or binary change
  shows only **Reject** (`preview_too_large`).
- The console's AI panel offers **Allow once** only up to 70,000 characters or
  4,000 lines a side. Allow a longer change from your terminal with
  `ai respond --allow`, which prints it in full.
- In the console, a change longer than its box scrolls. **Allow once** works only
  after you scrolled to its end; a line under the box says how many lines are still
  below.
- If the file changes after you saw the request, the write is denied
  (`changed`).

The change is kept only in the request's own file (readable only by you). It is
not redacted, so you judge the real content, and it is deleted when the request
is answered, expires or the session ends. It never reaches the transcript, an
event, a log or the audit.

Every allow names the request as you saw it (its fingerprint). An allow for a
request that changed since is refused.

### Who may answer

| Who | Allow once | Reject | Cancel |
| --- | --- | --- | --- |
| You, in the console's AI panel | yes | yes | yes, at once |
| You, at the terminal running `ai run` | yes | yes | yes (Ctrl-C) |
| You, `ai respond --allow` in your own terminal | yes | yes | `ai cancel` |
| An AI agent: `agentflow_ai_respond`, or `ai respond` inside an agent | **no** | yes | yes |
| The session itself | no | no | no |

**Cancel session** in the console stops the session at once: your click is the
confirmation, even when you set `autonomy.actions.ai.cancel` to `suggest`,
because stopping is a safety action. `ai cancel` and `agentflow_ai_cancel`
follow your autonomy policy, so they may ask first. No autonomy setting decides
who may answer: the rules above do (there is no `ai.respond` action). If the session
has not stopped 10 seconds after the console says the cancel was sent, it offers to
send the cancel again.

`ai respond --allow` shows the whole request on standard error and asks y/N there.
Input typed before the question appears is dropped (Linux and macOS). It refuses
inside an AI agent and without a terminal, and it ignores `--yes`. It also refuses
unless standard error is the terminal you type at, at least 20 columns wide
([how a long line is shown](#how-a-long-line-is-shown)). The pre-bash hook blocks
agents from running it. `agentflow_ai_respond` accepts only `reject`. Agentflow
only ever chooses an "allow once" option for a harness, never "allow always".

## Agentflow's MCP server in a session

With **Give the harness agentflow's read-only tools** on
(`ai.sessions.agentflow_mcp`, the default), the harness gets one MCP server:
`agentflow mcp --session ID`. It has only these read-only tools:
`agentflow_context`, `agentflow_scope_check`, `agentflow_ac_checklist`,
`agentflow_commit_validate`, `agentflow_docs_search`, `agentflow_docs_get` and
`agentflow_policy_explain`. It has no `agentflow_ai_*` tool, and its client
(`ai-session:<id>`) can read only: every write and every approval is refused
(`session_read_only`). No environment value is passed to it.

Inside a session, every process has `AGENTFLOW_ACP_SESSION` set. Agentflow then
treats the process as the session's own client: it can read, and it cannot
write, start a session or answer a request.

This variable is one layer, not a boundary: the harness's own shell, which
agentflow cannot see, can unset it. A harness that then runs `agentflow ai run`
counts as an ordinary agent. What bounds it is the limits below, which
agentflow counts in the session store under its lock whatever the caller's
environment says, and the `confirm` ceiling of an agent's session.

## Limits

| Limit | Default | Setting |
| --- | --- | --- |
| Sessions at once | 2 (1 to 4) | `ai.sessions.max_running` |
| Sessions per worktree | 1 | |
| Starts | 10 an hour | |
| Session time | 30 minutes (1 minute to 4 hours), for each turn | `ai.sessions.max_duration` |
| Idle time | 10 minutes (1 minute to 1 hour), within a turn | `ai.sessions.idle_timeout` |
| Time kept open between turns | 0: end after the turn (0 to 1 hour) | `ai.sessions.stay` |
| Turns | 10 per session (1 to 50) | `ai.sessions.max_turns` |
| Turns waiting | 3 per session | |
| Time to answer a request | 5 minutes (30 seconds to 30 minutes) | `ai.sessions.ask_timeout` |
| Requests waiting | 4 per session | |
| Requests | 30 a minute per session | |
| Terminals | 4 at once, 64 per session | |
| What the harness sends as messages and updates | 64 MiB; past it the session ends `limit_output` | |
| Tool calls followed | 4,096 per session; past it the session ends `limit_output` | |

### Your own settings hold whatever `AGENTFLOW_HOME` says

A caller can set `AGENTFLOW_HOME` to a fresh folder. When it is not your
account's own agentflow home (`~/.agentflow`, found from your account, not from
`HOME`), your settings there still hold, and can only make a session stricter:

- **Let agents start sessions** off, the isolated home, `unasked: cancel` and
  the read-only MCP server off win.
- The session limits and the time limits take the lower value.
- Retention: the lower `keep_days` wins, and `keep_transcripts` off in either home
  wins, so sessions and transcripts can go sooner than the other home says.
- Only your session modes (`ai.sessions.modes`) apply: agentflow cannot tell which
  mode asks more, so the other home's modes are ignored.
- A harness you turned off stays off.
- Every autonomy level takes the lower one.
- The confirmations of the `ai` commands themselves (`ai run`, `ai review` and the
  rest) expire within your `approval_window` (5 minutes when you set none) when it
  is shorter than the other home's. If agentflow cannot find your account, check
  your home or load its `config.yml`, they expire within 1 minute. Other actions
  keep the other home's window.
- Your `deny` and `ask` rules apply first. No `allow` rule applies, neither
  yours nor one in the other home, so a rule there cannot skip a request your
  settings ask about.
- The running, per-worktree and hourly limits count the sessions of every home:
  a session in another home leaves a small record in your own home (its ID,
  worktree, state and times, never its prompt or transcript), and every start
  counts those records.

Such a session is still not shown in your console, which reads your own home.

The harness may report a cost. Agentflow shows it as reported by the harness and
does not enforce it; the time limits bound what a session can spend.

## What agentflow cannot control

- **The harness's own tools.** A harness can run its own shell or edit files
  without asking agentflow. Agentflow cannot see or stop that. It reports tool
  calls the harness ran without asking, cancels the session when one names a place
  outside the worktree, and lists the changed files when the session ends. Every
  change is in your worktree, as a diff to review.
- **Your home folder.** The harness runs with your real home, so it can use your
  git credentials, SSH keys and cloud profiles. Agentflow passes only a listed
  environment: no tokens, keys, `SSH_AUTH_SOCK`, proxy variables or `AGENTFLOW_*`
  variables, except the harness's own verified sign-in variables.
- **Processes of your own user.** A program that deliberately reads agentflow's
  files can imitate you. The checks stop agent use and prompt injection, not a
  hostile program you installed.
- **A program that fakes a terminal.** "Only a person may allow" means a person
  at a terminal, with no variable that marks an agent. That stops ordinary agent
  behaviour. It does not stop a program running as you that deliberately opens a
  pseudo-terminal and removes those variables: it can allow its own session's
  requests and start sessions as you, and the record says a person did it.
- **Processes that leave their group.** When a session ends, agentflow kills each
  terminal's process group. A process that moved to a group of its own (for
  example with `setsid`, or a daemon) keeps running.
- **A host that crashed.** The next `ai status` ends the session `host_lost`,
  kills the harness's and the terminals' process groups when it can show they
  are still the same processes (Linux and macOS), and deletes the waiting
  requests, the session's temporary folder and its answer key. A terminal
  whose first process has exited is still killed while a process of its group
  is in the session it started in; a group with no such process is left
  alone.
- **An agent that skips the confirmation.** An agent's `ai run` asks the agent to
  show you the summary. An agent that applies the confirmation itself can start a
  session without you. That session still asks you for every write and command,
  runs only in that agent's worktree, and cannot start another session. Turn off
  **Let agents start sessions** to stop agents from starting sessions at all.

## Where sessions are kept

Sessions live in the agentflow home, under `ai/sessions/<id>/`, readable only by
you. A transcript can hold secrets despite best-effort redaction. Agentflow keeps
ended sessions for 7 days (`ai.sessions.keep_days`), at most 50 sessions and
200 MiB. Turn off `ai.sessions.keep_transcripts` to delete the transcript when a
session ends. The waiting requests, the temporary folder and the answer key are
always deleted when a session ends. Nothing is written to the repository's event store except session
IDs, codes and counts.
