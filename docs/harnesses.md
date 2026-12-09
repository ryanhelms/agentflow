# AI harnesses

A harness is an AI coding agent that speaks the
[Agent Client Protocol](https://agentclientprotocol.com) (ACP), such as Gemini
CLI, or an ACP adapter for one, such as the adapter for Claude Code. Agentflow
finds the harnesses installed on your machine and says what to do about each one.

Detection never installs a harness and never starts a session. Agentflow installs one only when you ask it to ([Install a harness](#install-a-harness)); [AI sessions](ai-sessions.md) explains `ai run`, which does.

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
| `incompatible` | Found, but it does not speak ACP version 1, it is too old, or it is a program with a [common name](#a-common-name-needs-a-matching-version) that is not shown to be the registry's. |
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
a link. **Agentflow shows the command and never runs it by itself.** The one kind it
runs for you is an install, and only when you ask.

## Install a harness

When a harness or its ACP adapter is missing, or older than agentflow needs, and the
pinned ACP registry names an npm or uv package for it, you can let agentflow install
it:

```text
agentflow ai harnesses fix ID [--yes] [--json]
```

or press **Install** (**Update** for one that is too old) on its card on the
Harnesses page. Both do the same thing:

1. Show the exact command. Nothing has run yet.
2. Run it after you confirm (**Run** in the console, `y` or `--yes` in a terminal).
3. Show the package manager's output as it arrives. In the console you can hide the
   dialog while it runs, open it again from the card, and stop the install.
4. Probe the harness and report whether it is ready.

| | |
| --- | --- |
| What runs | `npm install -g --prefix ~/.agentflow/tools/npm <package@version>`, or `uv tool install <package==version>` with uv's folders set under `~/.agentflow/tools/uv`. The package and its exact version come from agentflow's pinned copy of the registry; a package without a pinned version is never installed |
| Where it goes | Agentflow's own tools folder in your agentflow home, not your global packages, so it needs no administrator rights. Detection looks in that folder before your PATH. For npm, agentflow adds a link to your `node` beside the adapter, since the adapter starts with it |
| What it needs | `npm` and `node`, or `uv`, on the PATH agentflow may use (the same checks as for a harness). Without them the fix says what to install first |
| Who may start it | Only you: the console's button, or the command in your own terminal. An AI agent is refused (`needs_person`), agentflow's never-list refuses the command in an agent's shell, and there is no MCP tool |
| What the page may ask for | Only the install of the harness you chose. The request carries the command you were shown; if the plan differs by then, agentflow refuses (`plan_changed`) and runs nothing |
| Its environment | Your home, language, proxy and package-manager settings (`npm_config_*`, `UV_*`), and a PATH of checked folders. No tokens or other credentials, and none of agentflow's own variables |
| Limits | One install at a time, 10 minutes, and its output is cut at 256 KiB. Output is cleaned of control characters and shown as text |
| Not offered | On Windows, for a harness that ships only as a download, and for harnesses you or a plugin defined. There the fix says why in one sentence (a plugin's or your own definition is not trusted to say what to run; agentflow does not unpack a download) and keeps the command to run yourself. Downloads await an owner decision: [the design](design/ui/harnesses.md#binary-downloads-owner-decision) |
| After it | When the harness then needs a sign-in, the finished dialog offers **Sign in to NAME**, which opens the usual sign-in dialog |

The report's `fix.runs` holds the exact command when an install is offered, and
`fix.command` stays the plain command for doing it by hand. To remove what agentflow
installed, delete `~/.agentflow/tools`.

## Sign in to a harness

A harness that needs you to sign in shows **Sign in** on its card, and so does each
terminal method it advertised, when the command passes the sign-in command rules (a plain
word list that starts with the harness's own command, with no environment prefix).

```text
agentflow ai harnesses fix ID --sign-in [--method M] [--yes] [--json]
```

| | |
| --- | --- |
| What runs | The command the card shows: agentflow's own login for Claude Code and Codex (`claude auth login`, `codex login`, run from the base CLI agentflow found), or the advertised method's command, run from the harness agentflow found. No shell is used |
| Who may start it | Only you, as for an install. An agent is refused, the never-list blocks the command in an agent's shell, and there is no MCP tool |
| What it cannot do | Type. Its standard input is closed, so a command that asks a question fails and the dialog says to run it in your own terminal. Copy stays beside Run for that. Not offered on Windows |
| Its environment | The install's list, plus where the harness keeps its sign-in (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`) and what a browser needs (`BROWSER`, `DISPLAY`, `WAYLAND_DISPLAY`, `XDG_RUNTIME_DIR`, `DBUS_SESSION_BUS_ADDRESS`). Credential variables are not passed |
| The result | After the command ends, agentflow runs the harness's sign-in check as you and reports its answer: "Signed in", "still signed out", or, where there is no check or `sign_in_check` is off, "cannot check". The exit code alone is never the answer |
| Its output | Shown in the dialog (a page to open becomes a link), kept in memory only, cleared once the sign-in worked, and never in events or logs |

## What a probe runs

A probe starts only a program that you put on your PATH or named in your own
settings:

1. Its version command (3 seconds).
2. One ACP `initialize` request (5 seconds by default). No other ACP request is sent.
3. Its own sign-in status command, only where agentflow has a verified one.

The first two run with a scrubbed environment: no tokens, no keys, no session IDs,
and an empty `HOME` under the agentflow home. On macOS an empty `HOME` may not hide
credentials a program keeps in the Keychain, so those two commands may still be able
to read them. This was not tested with a real harness.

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

`claude auth status` exiting 1 counts as signed out only when its output has the
line `"authMethod": "none",`. Agentflow takes that line from the field values the
Claude Code CLI reference documents; it was never checked against the real CLI. If
the CLI prints its JSON in another format, or prints anything else, the answer is
`unknown`, not signed out.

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

### A common name needs a matching version

Some registry commands are common words or the names of other programs: `bob`,
`cline`, `cortex`, `goose`, `muse` and `nova`. Agentflow compares the name as it does
for the programs it never runs, so `Goose.BAT`, `goose2` and `cline-1.2` count too. A
program found under one of them may be something else. Agentflow runs its version command first, and starts it for
`initialize` (or the sign-in check) only when that version is on the same release
line as the pinned registry entry: the same major version, or the same major and
minor version while the major is 0. With another version, or none, the harness is
`incompatible` with code `ambiguous_name`, an earlier `ok` probe is not used, and the
fix names the file found.

If the program is the harness, name the command in your own override, on the
**Settings** page or in your personal `config.yml`:

```yaml
ai:
  harnesses:
    overrides:
      goose:
        command: goose
```

Only your own override does this. A repository, a plugin or a registry update never
does. The list and the match rule are a judgement (R37), recorded in the program
ledger.

## Where definitions come from

Later layers win, field by field:

1. A pinned copy of the official ACP registry, built into agentflow, with each agent's icon. The Harnesses page shows the icon on the harness's card; the marks belong to their owners and only identify the harness. It is never
   fetched while agentflow runs.
2. Agentflow's own corrections to it.
3. Enabled declarative plugins, which can only add new harnesses. A plugin's harness
   may not name `ssh`, `docker`, `podman`, `kubectl`, `git`, `make` or `rsync` as its
   command or a base command (code `command`); your own override may. The list holds
   only these seven names: another remote or container tool is not refused by it.
4. Your personal settings, which can change any harness or add one. Outside a
   temporary folder, [only you can do that](#only-a-person-adds-or-changes-a-harness).
   An override that is turned off (in `ai.harnesses.disabled`) and whose ID the
   registry, agentflow or a plugin also defines is left out with `id_taken`, so it
   never merges over that definition.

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
and what that program receives. In every agentflow home that is not under a fixed
temporary folder, only a person can add, change or remove one: on the
**Settings** page, or with
`config set` or `config undo` in a terminal outside an AI agent and outside an AI
session. Anyone else is refused (`needs_person`), and a `confirm_token` or an approval
does not change this.

The fixed temporary folders are `/tmp`, `/private/tmp` and `/var/folders` (macOS),
and your account's own `AppData\Local\Temp` on Windows. Agentflow does not read
`TMPDIR` or `TEMP` for this, because a repository's environment can set them. So a
home you moved for good (`AGENTFLOW_HOME`) counts as yours, and a test's `mktemp`
home does not.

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
  or undo its offer. [`ai harnesses add`](#share-a-harness) offers a harness this way.

Limits of the rule:

- **An offer can meet a later harness.** A plugin or an agentflow update can later add
  a harness with the ID you offered earlier. The two then merge, and the offered
  fields win. The harness stays off. If you switch it on, you get the offered fields,
  so read them first.
- **Another agentflow home.** A home set with `AGENTFLOW_HOME`, such as the temporary
  one of a test, is not covered, unless its `config.yml` is or links to the file in
  your own home. This includes a home of your own that you moved there for good.
- **Plugins.** The rule covers `ai.harnesses.overrides` only. Turning on a plugin
  that adds a harness has
  [its own rule](#only-a-person-turns-on-a-plugin-that-adds-a-harness).

Both rules stop ordinary agent behaviour, not a program running as you that fakes a
terminal or edits `config.yml` itself.

## Only a person turns on a plugin that adds a harness

A plugin whose manifest adds a harness puts a program on your harness list that you
did not pick. Only a person can turn on such a plugin (`plugins.<id>.enabled: true`):
on the **Settings** page, or with `config set` or `config undo` in a terminal outside
an AI agent and outside an AI session. Anyone else is refused (`needs_person`), and a
`confirm_token` or an approval does not change this. The rule holds in every agentflow
home, temporary ones included.

For the same reason, only a person can turn on:

- a plugin that is neither installed nor built into agentflow, because it could add a
  harness once it is installed;
- any plugin while the plugin registry cannot be read, because agentflow cannot tell
  whether it adds a harness.

Anyone who may save settings can still turn a plugin off, or turn on an installed
plugin that adds no harness. Like the rules above, this one stops ordinary agent
behaviour, not a program running as you that edits `config.yml` itself.

## Settings that would not load are never saved

A save is refused, for everyone, when it would write a `config.yml` that agentflow
cannot load, such as `ai.harnesses.poll_interval: 1s`, `probe_timeout: 1h` or more
than 64 `disabled` IDs. Detection ignores every harness setting of such a file, the
ignore list included.

## Share a harness

You can give another person your harness definition as a file, or add theirs.

```text
agentflow ai harnesses export ID [--json]
agentflow ai harnesses add FILE [--dry-run] [--yes] [--json]
```

| Command | MCP tool | Does |
| --- | --- | --- |
| `ai harnesses export` | none | prints the harness as a shared file |
| `ai harnesses add` | `agentflow_ai_harness_add` (`share`, the file's text; `dry_run`; `confirm_token`) | adds the harness to your settings, switched off |

**A shared file chooses a program on your PATH and its arguments.** Agentflow starts
that program when the harness is probed or used. Read both before you add the file.

### The file

```yaml
agentflow_harness: 1   # required
id: my-agent           # required: an ID you do not have yet
command: my-agent-acp  # required: a bare name, looked up on your PATH
name: My agent
kind: adapter          # native or adapter
args: [--acp]
version_args: [--version]
no_version: false
base_name: My CLI
base_commands: [my-cli]
min_version: 1.2.0
```

### What `add` refuses

- A file that is not in this format: larger than 16 KiB, with an unknown key, with YAML
  anchors or aliases, or with more than one document.
- `id_taken`: an ID that the registry, agentflow, an installed plugin (turned on or
  not) or your overrides already define.
- `share_field`: any `status_*`, `credential_env` or `config_env` field. They would
  hand your sign-in check or your variables to a program someone else chose.
- A file with no command.
- A `name` or `base_name` with a character you cannot see: a control or formatting
  character (a zero-width space, a tag character), a variation selector, or a space
  that is not the plain one.
- What a plugin's harness may not do: an absolute command, a package runner,
  interpreter, shell or downloader, or an argument that is not a plain word or flag
  (no path, host or URL).

A file that is in the format gets a list: each ID, sign-in field and missing command
problem, then only the first problem of the plugin rules. A second one can show after
you fix the first.

### What the add does

`--dry-run` shows the definition, every problem and the two settings it would save, and
writes nothing. Without it, the add is one settings save:

- It sets `ai.harnesses.overrides.<id>` and adds the ID to `ai.harnesses.disabled`, so
  the harness starts switched off and nothing probes it.
- It always asks. A person answers y/N, or passes `--yes`. An agent's `--yes` is
  ignored, but an agent can answer its own confirmation: Agentflow cannot tell that you
  agreed. The harness still lands switched off, and only you can switch it on.
- The confirmation, and `--dry-run`, say when a harness you already have runs the same
  command or has the same name. A registry or agentflow harness that runs the same
  program leaves the list once you switch yours on, so check which one you pick.
- It is a loosening change, so your `console.autonomy` rule applies.
- `config undo` takes it back. Only a person can, because the undo takes the ID off the
  disabled list.

To use the harness, take it off **Harnesses to ignore** in Settings (AI harnesses), or
use `config set` in your own terminal. An AI session can neither add nor export.

With `-` as FILE, the file comes from standard input, which leaves no answer for the
question. Use `-` with `--dry-run`.

### What `export` writes

`export` prints the harness as the registry, agentflow, your enabled plugins and your
overrides define it, also when it is switched off. As in detection, your overrides and
plugins count only when your agentflow home and `config.yml` pass its checks; if they do
not, `export` says so in a warning. It leaves out every sign-in field and refuses:

- a command that is an absolute path (`export_absolute`);
- an argument that holds an absolute or `~` path (`export_path`);
- an argument that holds a known token shape, an address with a password, or a value for
  a name such as `--api-key`, `--token` or `password=` (`export_secret`).

The refusal names the argument by its place and flag, never its value. It warns
(`share_args`) about another argument that `add` would refuse, such as `--log=../run.log`.
**Read the file before you send it:** these checks find common shapes, not every secret.

A harness that the other person already has, such as one from the registry, is refused
as `id_taken`: change the `id` in the file.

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
unsafe to paste into a shell is not shown. A sign-in command keeps only the
variables the harness's `config_env` names, and is also shown in a PowerShell form
(`$env:NAME = 'value'; & 'program' 'arg'`) for Windows. Events carry no paths, arguments or
harness text.

The full contract is the "Phase 6" section of the
[event-driven platform decision](knowledge/engineering/decisions/event-driven-platform.md#phase-6).
