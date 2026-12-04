# Plugins

A plugin adds behaviour to agentflow without changing agentflow. It can react to
events, such as a failing CI run, and it can deny operations you choose to block.
This page is for two readers: you, if you add plugins to your own machine, and
you, if you write them.

Plugins belong to you, not to a repository. You install them into your agentflow
home and turn them on in your personal settings. A repository can turn a plugin
off for itself. It can never install one, turn one on, or make one stronger. A
cloned repository runs no plugin code.

Plugins run inside the repository console (`agentflow ui`). With no console
running, no plugin handler runs. Permission rules are the one exception: they
apply in every agentflow process that runs a command.

## Read this first: a plugin runs as you

A plugin is code from its author.

| Kind | What runs | What it can reach |
| --- | --- | --- |
| Declarative (YAML) | Nothing of the plugin's own. agentflow reads the rules. | Only what its permissions list. |
| Process (a program) | The program, as your user account. | Everything your user can read, and the network. |

agentflow starts a process plugin with a clean environment: no tokens, no cloud
keys, no session IDs, and a `HOME` inside the plugin's own data directory. **That
is not a sandbox.** The program can still read your files and open network
connections. Add a program plugin only if you trust its author and have read its
code.

What agentflow does guarantee, for every plugin:

- It shows every permission and the content hash before it installs, to
  whoever runs the command: you, or an AI agent working for you. See [Agent
  sessions can add, remove and approve
  plugins](#agent-sessions-can-add-remove-and-approve-plugins).
- It never downloads anything. `plugin add` reads a local path.
- It always takes two steps, whatever your approval settings say: first the
  summary, then the install. The second step is tied to the files in the
  summary.
- It checks the installed files against their hash before every start. A changed
  copy never runs.
- A plugin never sees a confirmation token. Its writes wait for you.
- A plugin starts turned off.

## Agent sessions can add, remove and approve plugins

An AI agent session, such as Claude Code or Codex, can build a plugin and
install it without you. So can a script. Agentflow does not refuse `plugin add`,
`plugin remove` or `plugin approve` from an agent session or a non-interactive
shell, and its Claude Code hook does not block them.

**What this means for you.** A program plugin that an agent installs and turns
on runs as you, and you may not have read it. An agent can also remove a plugin
whose rule denies operations, and approve a write a plugin asked for. If you
want a person to decide, do not ask an agent to do these things, and read the
audit log (`audit.log` in your agentflow home): every add, remove and approve is
written there.

What still holds for every caller:

- **Two steps.** The first call shows the summary and changes nothing. Only a
  second call applies it: your `y`, the `--yes` flag, or the `confirm_token` of
  the tool. No approval setting skips the first step.
- **The summary is always shown.** With `--yes` it is printed before the
  change. A tool returns it with the token.
- **The hash check.** The second step is tied to the files in the summary. If a
  file changed, it fails and nothing is installed.
- **A plugin starts turned off.** Turning it on is a separate change to your
  personal settings, with its own review.
- **Only a person turns on a plugin that adds an AI harness.** For the same
  reason, `plugin add` from an agent session or a non-interactive shell refuses
  (`needs_person`) a new version of a plugin that is already turned on, when
  that version adds or changes a harness. See
  [Harnesses](harnesses.md#only-a-person-turns-on-a-plugin-that-adds-a-harness).

| Task | Command | Tool |
| --- | --- | --- |
| Install | `agentflow plugin add PATH [--yes]` | `agentflow_plugin_add` |
| Remove | `agentflow plugin remove ID [--yes]` | `agentflow_plugin_remove` |
| Approve a plugin's write | `agentflow plugin approve OP_ID [--decline] [--yes]` | `agentflow_plugin_approve` |

### Build a plugin from an agent session

Ask the agent for the plugin you want. It follows these steps:

1. **Write the plugin.** A YAML file for rules ([Write a declarative
   plugin](#write-a-declarative-plugin)), or a directory with a manifest and a
   program ([Write a process plugin](#write-a-process-plugin)).
2. **Build the program**, for a process plugin: for example
   `go build -o my-plugin .`. Agentflow never builds or downloads anything.
3. **Preview it.** `agentflow plugin add PATH` without `--yes`, or the first
   call of `agentflow_plugin_add`, checks the manifest and shows the ID, hash,
   program, extensions and permissions. Nothing is installed.
4. **Install it.** `agentflow plugin add PATH --yes`, or the second tool call
   with its `confirm_token`.
5. **Turn it on.** `agentflow config set plugins.<id>.enabled=true`.
6. **Check it.** `agentflow plugin list` shows its state once the console
   (`agentflow ui`) is running.

## Add a plugin

```text
agentflow plugin add PATH [--yes] [--json]
```

Run the plugin commands from inside a Git repository: agentflow opens it to read
your approval settings. `PATH` is a local directory that holds
`agentflow-plugin.yml`, or, for a declarative plugin, a single YAML file. A web address, a `git@` address or a
`file:` address is refused. Build a program plugin before you add it: agentflow
never runs `go build`, `npm`, `pip` or `git`.

The command reads the files once and shows:

- the plugin's ID, name, version, tier and content hash;
- the program to run, for a process plugin;
- every extension it adds, and every permission it asks for: the events it may
  receive, the events it may publish and the commands it may run;
- the version it replaces, for an upgrade;
- for an upgrade of a plugin that is turned on, each harness the new version adds or
  changes, with its program: it is available at once, without a separate step.

Type `y` to install, or pass `--yes` to install without the question. The
summary is printed either way. Your approval settings do not skip it:
`plugin.install` takes both steps even when your autonomy is `auto`.

The confirmation is tied to the files you were shown. If a file changes between
the preview and your answer, the install fails with `operation_changed`: run
the command again.

Some paths are refused and nothing is written:

- a symbolic link, a device, a socket or a pipe, in the plugin or as `PATH`;
- more than 256 files, or more than 16 MiB;
- a `.git` directory;
- a manifest that does not validate, or one that uses an extension point agentflow
  has reserved for later;
- a process plugin whose program is missing or not executable.

### What `plugin add` writes

Everything goes under your agentflow home (`~/.agentflow` by default). Agentflow ignores
an `AGENTFLOW_HOME` inside a git repository, so a repository can't supply installed or
enabled plugins that way:

```text
~/.agentflow/plugins/
  installed.json          the list of installed plugins
  <id>/
    <16 characters of the hash>/   the installed copy, read-only
    data/                          the plugin's own writable place
```

The copy is checked against its hash after it is written. Adding the same files
again changes nothing. Adding a different version of an installed plugin is an
upgrade: it asks again, keeps the `data/` directory and removes the old copy
after the new one is in place. Adding the same version when its installed copy no
longer matches its hash repairs the copy.

## Turn a plugin on or off

A new plugin is off. To turn it on, open the Settings page and tick
`plugins.<id>.enabled`, or run:

```text
agentflow config set plugins.<id>.enabled=true
```

Turning a plugin on loosens what runs on your machine, so the Save review lists
it and asks for your tick, like any other loosening change. To turn it off, set
the same field to `false`.

Turning off a plugin that has a [permission rule](#permission-rules) loosens too,
because the operations it denied are allowed again. The Save review asks for your
tick, and the save answers to `console.autonomy`: with `console.autonomy: suggest`,
agentflow only suggests the change and does not save it. If the plugin registry
cannot be read, turning off any plugin counts, because it may have a rule.

A repository can turn plugins off for itself in `.agentflow/config.yml`:

```yaml
plugins:
  disabled: [ci-notify]
```

This turns off the plugin's handlers in that repository. It never removes a
permission rule that you installed. Saving it from Agentflow for a plugin with a
permission rule installed on your machine still counts as loosening, and asks for
your tick.

A plugin's own settings appear on the Settings page in a group named after the
plugin. They are saved in your personal settings, under
`plugins.<id>.settings`.

## See what is installed

```text
agentflow plugin list [--json]
```

One line per plugin: ID, version, tier, whether you turned it on, whether this
repository turns it off, and the last state the console reported. A line ends
with `FILES CHANGED` when the installed copy no longer matches its hash. Run
`plugin add` again to repair it.

`--json` adds the hash, the extensions, the permissions and each plugin's newest
undelivered events (`dead_letters`, at most 20, without their payloads). AI clients can read
the same list with the `agentflow_plugin_list` tool.

| State | Meaning |
| --- | --- |
| `installed` | Installed and turned off. |
| `starting` | Turned on and starting. |
| `running` | Working. |
| `degraded` | Running, but a program plugin missed pings or was slow to answer. |
| `backoff` | A program plugin stopped. agentflow starts it again later. |
| `failed` | Will not start until its settings, its enabled flag or its files change. |
| `stopped` | Turned off, or the console stopped. |

The code next to a state says why: `hash_mismatch` and `manifest_invalid` mean the
installed files changed, `crash_loop` means five restarts in ten minutes, and
`launch`, `protocol`, `timeout`, `exited` and `crashed` describe a program that
could not start or stopped.

## Remove a plugin

```text
agentflow plugin remove ID [--yes] [--json]
```

It shows what it deletes, then asks. `--yes` skips the question, not the
summary.

After the confirmation, this deletes the plugin's entry, its installed copy, its
data directory and the `plugins.<id>` block in your personal settings. Each folder
is first moved aside, then deleted without following a link: a folder swapped for a
link while it is removed never leads the removal outside it. The console
stops the plugin when it sees the change. The rest of your settings file, with its
comments, stays as it was. Removal cannot be undone: add the plugin again to get
it back, without its data.

## Try the two samples

Both are in `examples/plugins/` in the agentflow repository.

**`ci-notify`** is a YAML plugin. When the checks of a branch you work on start
failing, it runs the `notify` command.

1. Add it: `agentflow plugin add examples/plugins/ci-notify`. Read the summary,
   then answer `y`.
2. Turn it on: `agentflow config set plugins.ci-notify.enabled=true`.
3. Route the `ci.failed` signal in your notification settings. With no route,
   `notify` reports that it is disabled and sends nothing.

When a failure arrives and a route exists, the plugin's write waits for you. A
plugin's writes never run on their own, even if your approval level is `auto`.

4. Approve it: copy `agentflow plugin approve <operation ID>` from the Approvals
   panel or the plugin's card, run it and answer `y`. The console then sends
   the notification once. See [Approve a plugin's
   write](#approve-a-plugins-write).

**`timeline-hints`** is a program. When an operation fails, it adds a one-line hint
to that operation on the timeline, such as "The candidate changed after review.
Prepare it again."

1. Build it: `cd examples/plugins/timeline-hints && go build -o timeline-hints .`
2. Read `main.go`. It is about 150 lines and uses only the standard library.
3. Add it: `agentflow plugin add examples/plugins/timeline-hints`.
4. Turn it on: `agentflow config set plugins.timeline-hints.enabled=true`.
5. Make an operation fail, for example run `agentflow commit` with a confirmation
   token from an earlier preview after you changed the files. The failed
   operation shows its hint on the timeline.

The Plugins page of the console shows both plugins and their state.

## What a plugin can and cannot do

A plugin has no permission unless its manifest lists it, and you see the list
before you install.

| A plugin may | Limits |
| --- | --- |
| Receive events | Only `git.*`, `config.*`, `gh.*`, `op.*`, `commit.*` and `hook.*` events, and `plugin.annotation.added`. Never approvals, client or UI events, or events that belong to no repository. |
| Publish an event | Only `plugin.annotation.added`: a note on an operation. At most 60 a minute. |
| Run a command | Only `notify` and `comment` (writes), and `ship.status`, `context`, `ac.checklist` and `review.threads` (reads). At most 10 a minute. |
| Deny an operation | Only a declarative plugin, with a permission rule. A rule can deny and never allow. |

A plugin cannot run `commit`, `push`, `pr`, `promote`, `delegate`, anything under
`approval`, `policy`, `config`, `plugin` or `setup`, or any command it did not list.
It cannot confirm its own write: under `auto`, a plugin's write still waits for an
approval from outside the plugin.

### Approve a plugin's write

The Approvals panel and the plugin's card on the Plugins page show the command to
run for a waiting write. Run it in the repository the plugin acted on:

```text
agentflow plugin approve op_0123456789abcdef0123456789abcdef
```

You can run it, and so can an agent session, with the command or the
`agentflow_plugin_approve` tool. `--yes` skips the question, not the summary.

It shows the plugin, the command, when the request expires and, in full, what the
command will do: the same confirmation summary the command shows you when you run
it yourself. For `notify` that is the notification (title, message, signal) and
where it goes; for `comment` it is the ticket and the whole comment body. Then it
asks `Proceed? [y/N]`.

The plugin host stores that summary in the approval record (mode 0600) when it
first holds the write. Before it stores it, it removes control and bidi characters
and replaces any value under a key that names a secret (`token`, `password`,
`webhook` and similar) with `(redacted)`. The summary prints as indented JSON, all
of it, however long; strings keep their escapes, so `\n` marks a line break.

Plugin approve refuses, and only `--decline` answers:

- a request the plugin host did not describe;
- a request for a command other than the writes a plugin may run (`notify`,
  `comment`);
- a request without its full summary, for example one over 256 KiB.

After `y`:

- The console runs the write once, by itself, as the plugin. The plugin does not
  have to ask again. If it resumes the write anyway, only one of the two runs it,
  and nothing more is published:
  - the console ran it first: the plugin's call returns `failed` with code
    `resumed_by_host`;
  - the plugin ran it first: the console runs nothing.
- Its `op.*` events and result appear on the timeline with the client
  `plugin:<id>`.

`--decline` cancels the write instead, and it never runs. A write that is not
approved before it expires is dropped. Plugin approve only answers requests that
a plugin made: it refuses any other approval.

The client name `plugin:<id>` belongs to the plugin host. `agentflow mcp --client`,
the hooks and every other caller that names itself `plugin:...` are refused, so
no other program can ask, or answer, as a plugin.

The console keeps a waiting write in memory. If the console restarts (or stops)
before you approve, the write cannot run: approving it is refused with
`daemon_restarted`, and the request is cancelled so it never runs later. The console's
Approvals page marks such a request as left by a restart. The plugin asks again the
next time its event arrives. A held write does not run either when, before it would,
the plugin was turned off, replaced by another version, or lost the command from
`permissions.invoke`.

While your personal `config.yml` cannot be read, the console starts no plugin and
runs no plugin write. Plugins already running keep running. A new write waits for
you as always, and one you approve waits too; a plugin's own retry of it is refused
with `config_unreadable`. Once the file reads again, the plugins return to their
settings, and the waiting writes are checked against them and run or are dropped.
The console's Plugins page says so, shows what agentflow reported about the file, and
does not say which plugins are enabled.

An approved write that has started is not cut off when the console stops, or when
the plugin crashes or is turned off. A stopping console waits up to 10 seconds for
it, then cancels it.

Every command a plugin runs appears on the timeline like your own, with the client
`plugin:<id>`.

## Write a declarative plugin

A declarative plugin is one YAML file. Start from
[`examples/plugins/ci-notify/agentflow-plugin.yml`](../examples/plugins/ci-notify/agentflow-plugin.yml).

```yaml
schema: 1
id: ci-notify
name: CI failure notifications
version: 0.1.0
description: One line about what it does.
tier: declarative
permissions:
  subscribe: [gh.ci.updated]
  invoke: [notify]
extensions:
  handler:
    - name: ci-failed
      on: [gh.ci.updated]
      when:
        - {field: payload.state, equals: failure}
      actions:
        - invoke:
            command: notify
            input:
              signal: "{{settings.signal}}"
settings:
  - key: signal
    type: string
    default: ci.failed
    label: Notification signal
    description: The notification signal to send.
```

The manifest is checked strictly: an unknown key is an error. These rules apply:

- `id` is 2 to 40 characters: lowercase letters, digits and hyphens, starting with a
  letter. It cannot be `agentflow`, `builtin`, `daemon`, `cli` or `mcp`, or start
  with `agentflow-`.
- `version` is a semantic version without a leading `v`. `tier` is `declarative` or
  `process`.
- Every pattern in `on`, every `invoke` command and every `annotate` action must be
  covered by `permissions`. Every permission must be inside the lists above.
- A manifest may have up to 32 handlers, 32 rules and 32 settings, 16 conditions per
  handler and 4 actions per handler. The file is at most 256 KiB.

### Handlers

A handler runs for each event that matches `on`. If every condition in `when` holds,
its `actions` run in order. If an action fails, the handler stops for that event and
the event goes to the dead-letter list (`~/.agentflow/plugins/deadletter.jsonl`).
An action that is waiting for your approval does not count as a failure.

A condition tests one field with exactly one operator: `equals`, `not_equals`, `in`
(a list) or `exists` (true or false). A field is `type`, `repo`, `worktree`, `source`,
`correlation_id`, or `payload.<key>` with more keys after it for nested values. A
missing field reads as null.

An action is `invoke` or `annotate`:

- `invoke` runs a command with `input`. It cannot set `confirm_token`.
- `annotate` adds a note to an operation on the timeline, with `text`, an optional
  `https` `url` and a `level` of `info` or `warning`. Use it only in a handler whose
  `on` patterns are all `op.*` events.

### Templates

Strings in `input` and in `annotate` can insert values with `{{event.<field>}}` and
`{{settings.<key>}}`. Write the name with no spaces inside the braces. There are no
functions, conditions or loops. A string that is exactly one placeholder keeps the
value's type, and any other string gets the value as text, with a list joined by
commas. A missing value becomes an empty string. A rendered string, or a value a
single placeholder inserts (an object or list by its JSON size), is at most
64 KiB; a longer one fails the action rather than being cut.

### Permission rules

A rule denies the operations it matches, and tells the caller why.

```yaml
extensions:
  permission_rule:
    - name: no-push-on-fridays
      match:
        operation: [push]
        branch: [release/*]
      deny: Pushes to release branches are paused. Ask in the release channel.
```

Every non-empty list in `match` must match, and any entry in a list may match.
Entries are glob patterns. A rule never applies to `config.*`, `plugin.*`,
`approval.*` or `policy.*` operations, so you can always turn a plugin off. Only
declarative plugins have rules.

### Settings

Each setting becomes a field in the plugin's group on the Settings page. A setting
has a `key`, a `type` (`boolean`, `string`, `integer` or `string-list`), a `label`
and a `description`, and may set a `default`, an `enum` (strings only), `min` and
`max` (an integer needs both), `min_duration` and `max_duration`, `applies` (`live`
or `restart`), `advanced` and a `widget` that suits the type. Settings that need a
secret or a file path are refused: no secret or path reaches a plugin.

## Write a process plugin

A process plugin is a directory with the manifest and a program. Set
`tier: process` and name the program:

```yaml
tier: process
exec:
  command: timeline-hints
  args: []
```

`exec.command` is a path inside the plugin directory, with no `..`. It is never
looked up on `PATH`. The manifest lists the events the program may subscribe to in
`on`, and has no `when`, `actions` or permission rules: the program decides what to
do.

agentflow starts the program with a clean environment and talks to it on standard
input and output with JSON-RPC 2.0: one JSON object per line, at most 1 MiB.

| Direction | Method | What it does |
| --- | --- | --- |
| agentflow to program | `initialize` | First message. Answer `{"protocol_version": 1}`. |
| agentflow to program | `event.deliver` | One event at a time. Answer `{}` when you are done. |
| agentflow to program | `settings.changed` | A notification: new settings values. |
| agentflow to program | `ping` | Answer `{}`. A program that misses pings is restarted. |
| agentflow to program | `shutdown` | Answer `{}`, then exit when standard input closes. |
| program to agentflow | `subscribe` | Choose the event patterns you want, within your permissions. |
| program to agentflow | `command.invoke` | Run a permitted command. |
| program to agentflow | `event.publish` | Publish `plugin.annotation.added`. |
| program to agentflow | `log` | A notification: one line for `data/plugin.log`. |

Send no request before you have answered `initialize`. The program finds
`AGENTFLOW_PLUGIN_ID`, `AGENTFLOW_PLUGIN_DIR`, `AGENTFLOW_PLUGIN_DATA` and
`AGENTFLOW_PLUGIN_PROTOCOL` in its environment. Its `HOME` and temporary
directory are inside its data directory, so keep what it stores there. The
installed copy is read-only. `examples/plugins/timeline-hints/main.go` is a
complete small program.

## Limits

| What | Limit |
| --- | --- |
| `initialize` | 5 seconds |
| One event delivery | 10 seconds, one at a time |
| Ping | every 30 seconds; 2 missed marks the plugin `degraded`, 4 restart it |
| Shutdown | 2 seconds, then the program is killed |
| A write still running when the console stops | 10 seconds, then cancelled |
| Restarts | the 5th within 10 minutes marks the plugin `failed` |
| Installed plugins | 32 |
| Log file | `data/plugin.log`, 1 MiB, one older file kept |

agentflow sets no memory or CPU limit on a program, and on Windows it stops only
the program itself, not the processes it started.
