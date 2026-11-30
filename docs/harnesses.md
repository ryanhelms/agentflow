# AI harnesses

A harness is an AI coding agent that speaks the
[Agent Client Protocol](https://agentclientprotocol.com) (ACP), such as Gemini
CLI, or an ACP adapter for one, such as the adapter for Claude Code. Agentflow
finds the harnesses installed on your machine and says what to do about each one.

Agentflow never installs a harness and never downloads one. Detection never starts a session; [AI sessions](ai-sessions.md) explains `ai run`, which does.

## List them, or check why one is missing

```text
agentflow ai harnesses [--probe] [--all] [--id ID]... [--json]
agentflow ai doctor [--probe] [--json]
```

| Command | MCP tool | Shows |
| --- | --- | --- |
| `ai harnesses` | `agentflow_ai_harnesses` (`probe`, `all`, `ids`) | each harness's ID, state, version and command, then its fix |
| `ai doctor` | `agentflow_ai_doctor` (`probe`) | checks marked `ok`, `warn` or `fail`, each with its fix, and the same report |

Both only read. Run them inside a git repository, as other agentflow commands.
In Claude Code, use `/agentflow:ai`.

## States

| State | Meaning |
| --- | --- |
| `native` | Found. The product's own CLI speaks ACP. |
| `adapter_installed` | Found. A separate ACP adapter for a CLI. |
| `adapter_available` | The CLI is installed, but its ACP adapter is not. |
| `needs_auth` | Found, and it needs sign-in. |
| `incompatible` | Found, but it does not speak ACP version 1, or it is too old. |
| `not_installed` | Nothing found. Listed only with `--all`. |

Finding a harness does not prove it works. The probe status says that:

| Probe status | Meaning |
| --- | --- |
| `none` | Found on your PATH; nothing has run for this version of the file. |
| `ok` | It answered with ACP version 1. |
| `cached` | An earlier result for the same file; the code says what it was. |
| `failed` | It timed out, exited, could not start or did not answer like an ACP agent. |
| `refused` | Agentflow did not run it; the code says why. |

Each harness that needs something carries a fix: a sentence, and often a command or
a link. **Agentflow shows the command and never runs it.**

## What a probe runs

A probe starts only a program that you put on your PATH or named in your own
settings:

1. Its version command (3 seconds).
2. One ACP `initialize` request (5 seconds by default). No other ACP request is sent.
3. Its own sign-in status command, only where agentflow has a verified one.

The first two run with a scrubbed environment: no tokens, no keys, no session IDs,
and an empty `HOME` under the agentflow home.

### The sign-in check uses your real home folder

| Harness | Runs |
| --- | --- |
| `claude-acp` | `claude auth status` |
| `codex-acp` | `codex login status` |

This is the only command agentflow runs with your real `HOME`. It runs in an empty
directory, without credential variables. Agentflow keeps only the answer (signed
in, signed out or unknown) and the time, never the command's output. You can add a
status command for another harness in your own overrides; a repository, a plugin
and the registry cannot.

Other harnesses show sign-in `unknown` with their own ways to sign in. `unknown`
does not mean signed out. If a variable such as `ANTHROPIC_API_KEY` is set,
agentflow reports `unknown`, not signed out, because you may sign in with it.

## Who may ask for a probe

| Who asks | When it probes |
| --- | --- |
| You, in a terminal outside an AI agent | always |
| You, with **Probe now** in the console | always |
| An AI agent: any MCP call, or the command line inside an agent session | only while automatic probes are on |
| A script or CI job with no terminal on standard input | the same as an agent |
| The console daemon | only while automatic probes are on, when a harness changes |

A refused request returns `probe_refused: needs_person` with the cached results.

A harness that a plugin defines is different: agentflow never starts it on its own,
for an agent, or in a probe of every harness, whatever the settings say. Only a probe
that names its ID runs it:

```bash
agentflow ai harnesses --probe --id <id>
```

In the console, use that harness's own **Probe now** button on its card. Until you do,
`ai harnesses --probe` without `--id`, `ai doctor --probe` and the **Probe now** at the
top of the Harnesses page skip it, and it shows probe `refused`, code `plugin_launch`,
with that command as its fix. `ai doctor` warns in its `harnesses` check and names
each such harness with its `--probe --id` command. `agentflow plugin add` shows the exact command, arguments
and version command it would run. So do `ai harnesses` (an "A probe by name runs:" line
under the harness), `ai doctor` and the line above the card's own **Probe now** on the
Harnesses page: the version command first (`--version` unless the plugin sets other
version arguments), then the command and its arguments, or "with no version command".

A plugin's arguments must be plain words or flags: an optional `-` or `--`, then
letters, digits, `.`, `_` or `-`, optionally `=` and a value of the same characters,
and no `..`. So a path, a host or a URL is refused, also when it is glued to a flag
(`-C/path`, `--output-file/x`, `user@host`), and agentflow leaves the definition out
with a problem. If your own override sets the command, the arguments and the version
arguments (or `no_version`) again, the harness is yours and follows the rules above.

Two settings control this. Both are **on by default**. Change them on the Settings
page (group **AI harnesses**) or from the terminal:

```text
agentflow config set ai.harnesses.auto_probe=false
agentflow config set ai.harnesses.sign_in_check=false
```

| Setting | When off |
| --- | --- |
| `ai.harnesses.auto_probe` | Agentflow only looks at files until you ask for a probe. |
| `ai.harnesses.sign_in_check` | Agentflow never runs a sign-in status command, whoever asks. |

## Where agentflow looks

Agentflow searches the PATH of the process that detects: your shell's for the
command line, the daemon's for the console. It skips what another party could have
put in reach, and `ai doctor` lists each one:

| Skip reason | What was skipped |
| --- | --- |
| `relative` | an empty, `.` or relative PATH entry |
| `inside_repository` | a directory inside a worktree of a repository agentflow is working in |
| `node_modules` | a project's `node_modules` |
| `unsafe_permissions` | a directory or file that others can change, or that another user owns |
| `shim` | a Windows `.cmd` or `.bat` file |

Package runners, interpreters, shells, programs that run their arguments as a
command, and downloaders (`npx`, `uvx`, `node`, `nodejs`, `python`, `gem`, `cargo`,
`corepack`, `bash`, `env`, `xargs`, `curl` and others) are never run. Agentflow
compares the file name without case, without a Windows extension and without a
version suffix, so `python3.12`, `PIP3.12.EXE` and `node22` are refused too. It checks
the command, the base commands, and the file a found command resolves to.

## Where definitions come from

Later layers win, field by field:

1. A pinned copy of the official ACP registry, built into agentflow. It is never
   fetched while agentflow runs.
2. Agentflow's own corrections to it.
3. Enabled declarative plugins, which can only add new harnesses.
4. Your personal settings, which can change any harness or add one. In your own
   agentflow home, [only you can do that](#only-a-person-adds-or-changes-a-harness).

A repository cannot add or change a harness. An `ai` section in a repository's
`.agentflow/config.yml` is ignored.

When two built-in entries find the same program (the legacy `kimi` entry and
`kimi-code` both install `kimi`), agentflow lists it once, as the entry its own
corrections name. Entries you or a plugin defined are always listed.

An override's `config_env` names directory variables passed to the sign-in
check, such as `CODEX_HOME`. Agentflow refuses a name that looks like a
credential (`TOKEN`, `SECRET`, `PASSWORD`, a `_KEY` ending and so on), one that
changes how programs are found or loaded (`PATH`, `LD_*`, `NODE_OPTIONS` and
so on), and any `AGENTFLOW_*` name.

```yaml
# your agentflow config.yml
ai:
  harnesses:
    disabled: [kimi]
    poll_interval: 30s
    probe_timeout: 5s
    overrides:
      gemini:
        args: [--acp]
      my-agent:
        name: My agent
        command: my-agent
        args: [acp]
```

## Only a person takes a harness off the ignore list

`ai.harnesses.disabled` lists the harness IDs agentflow never lists or starts. Anyone
who may save settings can add an ID. Only a person can remove one:

- on the console's **Settings** page, or
- with `agentflow config set` or `config undo` in a terminal outside an AI agent and
  outside an AI session.

Anyone else is refused (`needs_person`): every MCP call (`agentflow_config_set`,
`agentflow_config_undo`), the command line inside an agent or a session, and a script
with no terminal on standard input. A `confirm_token` or an approval does not change
this.

The rule covers every save that would remove an ID:

- setting a shorter or different list;
- `config set --unset ai.harnesses.disabled`;
- `config undo`. An agent cannot undo a save that added an ID, even its own, because
  that undo switches the harness back on.

If your `config.yml` does not parse, agentflow cannot tell which harnesses are off. It
then refuses every `config set` and `config undo` save that is not a person's.

## Only a person adds or changes a harness

An entry of `ai.harnesses.overrides` chooses the program agentflow runs for a harness
and what that program receives. In your account's own agentflow home (`~/.agentflow`,
or the older `~/.devflow`), only a person can add, change or remove one: on the
**Settings** page, or with
`config set` or `config undo` in a terminal outside an AI agent and outside an AI
session. Anyone else is refused (`needs_person`), and a `confirm_token` or an approval
does not change this.

The rule compares the file before and after the save, so it also covers
`config set --unset` and `config undo`.

Every change this rule covers is also a loosening change, for you too: the Save review
marks it, and your `console.autonomy` rule applies to it. So is an offer (below), because
it adds an entry.

Two changes stay open to anyone who may save settings:

- changing an entry's `name` or `base_name`, which are display names only;
- offering a new harness: an ID that the registry, agentflow, an installed plugin and
  your overrides do not define yet, listed in `ai.harnesses.disabled` by the same save.
  Its entry must also keep the rules of a plugin's harness: a bare command name looked
  up on your `PATH` (no absolute path), never a package runner, interpreter, shell or
  downloader, arguments that are plain words or flags (no path, host or URL), and no
  `status_*`, `credential_env` or `config_env` field. It stays off until you take it
  off that list. Read its command and arguments before you do. An agent cannot change
  or undo its offer.

Limits of the rule:

- **An offer can meet a later harness.** A plugin or an agentflow update can later add
  a harness with the ID you offered earlier. The two then merge, and the offered
  fields win. The harness stays off. If you switch it on, you get the offered fields,
  so read them first.
- **Another agentflow home.** A home set with `AGENTFLOW_HOME`, such as the temporary
  one of a test, is not covered, unless its `config.yml` is or links to the file in
  your own home. This includes a home of your own that you moved there for good.
- **Plugins.** The rule covers `ai.harnesses.overrides` only. An enabled plugin can
  also add a harness under a new ID.

Both rules stop ordinary agent behaviour, not a program running as you that fakes a
terminal or edits `config.yml` itself.

## Settings that would not load are never saved

A save is refused, for everyone, when it would write a `config.yml` that agentflow
cannot load, such as `ai.harnesses.poll_interval: 1s`, `probe_timeout: 1h` or more
than 64 `disabled` IDs. Detection ignores every harness setting of such a file, the
ignore list included.

## `ai doctor` checks

`ai doctor` exits 1 when a check fails, so a script can use it. The MCP tool returns
the report either way.

| Check | `warn` or `fail` when |
| --- | --- |
| `registry` | warn: the pinned registry copy is more than 120 days old |
| `home` | fail: the agentflow home is unsafe, so your overrides and plugin harnesses are ignored |
| `path` | warn: PATH entries or files were skipped |
| `definitions` | fail: a definition of yours or of a plugin was refused |
| `cache` | warn: the probe cache cannot be read, or others can reach it |
| `daemon` | warn: no console daemon runs, so nothing updates live |
| `auto_probe` | warn: automatic probes are off and some harness is not probed |
| `sign_in` | warn: a harness needs sign-in, or sign-in checks are off |
| `harnesses` | warn: no harness is installed and confirmed to speak ACP |

## What is untrusted

Registry text, a plugin's definitions and everything a harness answers are data.
Agentflow shortens them, removes control characters and shows them as text. Fix
text comes only from agentflow's own templates. A sign-in command that would be
unsafe to paste into a shell is not shown. Events carry no paths, arguments or
harness text.

The full contract is the "Phase 6" section of the
[event-driven platform decision](knowledge/engineering/decisions/event-driven-platform.md#phase-6).
