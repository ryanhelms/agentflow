# Repository console

Run `agentflow ui` from the checkout you want to manage, or ask your local AI
harness to open a agentflow screen. One daemon runs under your OS account. It
serves the configured repositories directly on the loopback interface.

## Open a screen from chat

Ask Agent Commander **“Open the task management provider editor for this
repo.”** Its coordinator calls `agentflow_ui_open` in the worktree selected for
the chat. This opens **Providers → Task management**. You can also ask for
Overview, Settings, Autonomy, Plugins, Harnesses, AI sessions or the flow editor
(`configuration`). The tool defaults to Providers and accepts an optional
provider role. [Screens](#screens) lists the names.

```json
{"screen":"providers","role":"task_management"}
```

Use `agentflow ui --screen providers --role task_management` for the same
destination from a terminal. An authorized harness opens the browser locally.
Chat receives the screen, role and reuse status. Agent Commander registers
`agentflow mcp --ui-only --client agent-commander --auto-open` for its lead
agent. The capability check omits `--auto-open` and exposes only
`agentflow_ui_open`.

## Repository addresses and tabs

The daemon assigns one hostname to each local clone. The first clone of
agentflow might be `http://agentflow.localhost/`. A linked worktree gets a
distinct path under the same hostname. A second clone with the same name
gets a hostname with a short suffix. The daemon keeps the mapping in the
developer’s private profile, so it survives restarts. No repository file or
system DNS entry is needed. Browsers must support loopback `.localhost`
subdomains.

On first launch agentflow tries port 80 so the usual address has no visible port. When it
cannot bind that port, it selects an available loopback port and shows it in
the URL. On subsequent starts it tries the remembered port first to keep
bookmarks and browser drafts at the same address. Use `--port N` to
choose a specific port when starting the daemon. `agentflow ui --status`
reports the listening port. `agentflow ui --stop` stops the daemon for all
clones. Both also find a daemon started while the machine had another host
name (macOS changes it when the network changes); `--stop` stops every one. The next eligible launch starts it again. An ordinary `agentflow ui`
returns to your shell and leaves the daemon running when the terminal closes.
Use `--foreground` to supervise a new daemon from the terminal and stop it
with Ctrl+C.

Recognized local desktop and interactive terminal sessions open one tab per
clone. Headless sessions, CI jobs and delegated workers skip automatic opening.
Opening another chat leaves
a live tab on its current screen. An explicit open request directs the tab to
the requested screen and worktree. Bringing the tab to the foreground depends
on the browser. Each worktree keeps its own unsaved Settings edits and staged
file edits in this browser. For example, you can leave a file half-edited, work
in another checkout, and return to the staged edit. Text typed into a file's
field and not staged yet is kept too, and so are the title, task reference and
delivery choice of the Save dialog. If the underlying file changes, the console
keeps the draft and asks you to recover or discard it before a preview.

A navigation sent to a tab is refused while a save or a publication is in
progress. A navigation to another worktree is also refused when the browser
could not store a draft, because the draft would be lost. The tab says why and
keeps the line until you dismiss it or a navigation is followed.

To try this with two linked worktrees, open the flow editor from the chat for
the first one, open **Files** and edit a value. Ask the chat for the second
worktree to open its flow editor, then ask the first chat to reopen its own.
The tab returns to the original checkout with the edit still staged. Restoring
a draft never publishes it.

## Reopen a bookmark or reconnect

After an authorized launch, this browser can revisit registered worktrees of
the same clone for 30 days. The initial one-time link goes straight to the
browser. A fresh profile, expired authorization or a different origin can show
the reconnect screen. Copy the suggested prompt into the chat for that
worktree, or run the displayed command from its terminal. The command names
the screen you were on, and the provider role when one was open, such as
`agentflow ui --screen providers --role task_management`. Use
`agentflow ui --no-open` in your own terminal to request a fresh one-time link
for a specific browser. Keep that link on your machine.

Only a person at a terminal gets the link: standard input is a terminal, and no
AI agent (`CLAUDECODE`, `CODEX_*` and the other agent variables) or AI session
(`AGENTFLOW_ACP_SESSION`) is in the environment. For anyone else,
`agentflow ui` opens the browser itself, says so and never prints, returns or
logs the link, with any flag; if no browser opens, it says to run
`agentflow ui` in your own terminal. `agentflow ui --no-open` refuses before it
starts the console or makes a link. The console's own startup step,
`agentflow ui --serve-child`, only reports that the console is ready and never
prints a link, whoever runs it; agentflow then asks the console for the link
over its private, encrypted control channel. Agents are also blocked from
running `agentflow ui --no-open` and `ui --serve-child` directly; that is a cheap
check that a script or a command built at run time gets around.

When agentflow opens the browser for you, the opener gets an environment built from a
fixed list (the system `PATH` and your account's real home), not the caller's, so a
variable such as `BROWSER` cannot choose the program that receives the link. The
display and locale variables do pass from the caller. On Linux, `DISPLAY`,
`WAYLAND_DISPLAY`, `DBUS_SESSION_BUS_ADDRESS` and `XDG_CURRENT_DESKTOP` choose the
desktop and its helper, so a process running as you can steer where the link opens.
The link is briefly visible in the process list while the browser opens.

This stops ordinary agent behaviour. It does not stop a program running as you
that deliberately fakes a terminal (a pseudo-terminal) and removes the variables
that mark it as an agent: it gets the link as you would, and can also read
agentflow's private files. Private browsing and clearing site data
remove browser-local credentials and drafts. A console started with v0.43.0
predates the daemon. Its first launch after upgrading opens the new address.

The repository name and branch stay visible while you navigate. Under
**Appearance**, choose **System**, **Light** or **Dark**. The console remembers
your choice for this browser origin when browser storage is available.

## Configure Agentflow from chat

Use a Agentflow MCP connection for the worktree you want to configure. If the
tools are missing after upgrading Agentflow, reconnect the MCP server or start a
fresh client session in that worktree. For a Codex checkout without a Agentflow
registration, run `agentflow setup plan --client codex` and review the project
registration with `agentflow setup apply --client codex`. Open a fresh session
after registration. [Client setup](../README.md#set-up-your-machine-engineers)

| Ask in chat | What Agentflow does |
| --- | --- |
| “Which setting controls local commits here, and where does it come from?” | Shows your preference, the repository ceilings and the effective rule. |
| “Set my personal commit preference to automatic. Keep the five-minute window.” | Previews the change to your user configuration. On approval, saves it on this workstation. |
| “Change the task provider’s search limit to 25 and open a draft PR.” | Reads the repository settings, stages the typed value, and shows its source diff, effective changes and publication destination before requesting approval. |
| “Show the release units and preview this change to their configuration.” | Reads the registered release configuration by path and previews your proposed source against its current revision. |
| “Check which configured provider connections are ready.” | Runs the checkout’s provider readiness checks and reports connections that need attention. |

`agentflow_config` handles inspection and preparation. `agentflow_config_apply` saves
the reviewed personal change or publishes the reviewed repository file.
The CLI exposes the same operations through `agentflow config OP`. Pass the
remaining fields as a JSON object on standard input or with `--input FILE`.
List the sources and read the repository configuration with these commands.

`agentflow config list --active` (`agentflow_config` with `active_only`) lists only
what the selected providers use, and says in `omitted` what it left out.

```sh
agentflow config list
printf '%s\n' '{"path":".agentflow/config.yml"}' | agentflow config read
```

### Change settings as one save

Every option in the personal (`~/.agentflow/config.yml`) and repository
(`.agentflow/config.yml`) layers is a field with an ID `<layer>:<path>`, for
example `personal:autonomy.local` or `repo:task_management.settings.repository`.
List them, with each value and where it comes from:

```sh
agentflow config fields --modified
agentflow config fields --group autonomy --json
```

Only the settings the selected providers read are listed. A provider picker
(`repo:<role>.provider`) always is, and so is a stored value that nothing reads.

Change several fields as one save. A path without its layer works when only one
layer has it.

```sh
agentflow config set --dry-run autonomy.local=auto repo:commit.subject_max=60
agentflow config set --unset approval_window autonomy.local=auto
agentflow config undo
```

- A value is literal text for a text field, a comma-separated list for a list of
  text (unless it starts with `[`), and JSON otherwise (`true`, `3`, `{"a": "b"}`).
- `--dry-run` runs the live checks and shows each change, its diagnostics and
  the repository diff. Nothing is written.
- A save is checked again, gated once and always confirmed, also under `auto`.
  Loosening edits (a higher autonomy level, a longer approval window, automatic
  PR publication, coordinator merges, fewer protected branches, turning SecOps
  off or leaving it no finding sources) are listed first.
- A save that changes `autonomy.*` or `approval_window`, or loosens policy, is
  gated by `console.autonomy` as well as `console.settings`; the stricter rule
  wins.
- The repository diff is left out while any sensitive field is set in the
  file, before or after the save.
- Changing a provider removes the stored settings the new one does not use and
  keeps the ones it accepts. Settings it cannot work without (the Jira or
  Confluence site, the Asana project, a fixture's file) must be in the same save.
  The preview lists the removals. The confirmation summary has them under
  `removes` and what stays under `keeps`. `config undo` restores them.
- A kept `repository` value that means something else for the new provider (the
  repository of the issues, then the repository of the task files) is named in a
  warning, with both meanings.
- A required setting that only your own `~/.agentflow/providers/` definitions give
  is accepted with a warning: teammates and CI would not have it.
- Removing a setting keeps the comments of the settings that stay. A comment
  directly above or beside the removed setting goes with it.
- Undo holds one record per worktree. After another save, Undo can no longer bring
  back what an earlier switch removed; take it from version control instead.
- All layers are written or none. If a layer file changes between the
  confirmation and the save, the save fails with `operation_changed`; preview
  again. So does a save whose settings folder (the agentflow home, the
  repository's `.agentflow` or the journal folder) was replaced, for a link or
  another folder, after the check: nothing is written through it.
- Personal edits apply at once: running consoles and MCP servers reload on the
  `config.layer.changed` event. Provider selections apply after agent sessions
  restart.
- Repository edits go to a draft pull request (default) or `--mode direct`,
  through the same publication rules as `agentflow_config_apply`, without touching
  the worktree. `--mode worktree` writes the file in this worktree instead, and is
  refused on a protected branch.
- `agentflow config undo` reverses the last save in this repository; fields
  changed since conflict unless you pass `--skip-conflicts`. A field whose pull
  request is still open cannot be undone: close the pull request. With
  `--skip-conflicts`, a value changed since the save is never removed; when the
  provider the undo restores cannot use it, nothing is undone. A second undo
  redoes the save. A `--mode worktree` save is undone only from the worktree
  that wrote it. When GitHub cannot be reached to check the pull request, the
  undo reverts the personal part alone and says so.
- Some saves only a person may make, in Settings or with `config set` or
  `config undo` in their own terminal. Anyone else is refused `needs_person`,
  whatever token or approval they hold:
  - taking a harness off `ai.harnesses.disabled`;
  - turning on a plugin whose manifest adds a harness, or a plugin agentflow
    cannot check (not installed, or the plugin registry cannot be read);
  - adding, changing or removing an entry of `ai.harnesses.overrides`, other
    than its display names, in any agentflow home but a temporary one under
    `/tmp`, `/private/tmp` or `/var/folders` (Windows: your account's
    `AppData\Local\Temp`). `TMPDIR` and `TEMP` do not count. An agent may still
    offer a new harness that stays switched off; an offer whose ID another layer
    already uses is refused `id_taken`.
- Personal YAML never leaves your machine: previews and the console show field
  values only.

Agents use `agentflow_config_fields`, `agentflow_config_preview`,
`agentflow_config_set` and `agentflow_config_undo` with the same rules. The
console's Settings page calls the same commands through
`GET /api/settings/catalog`, `POST /api/settings/preview`, `POST /api/settings/save`
and `POST /api/settings/undo`, and gets live values from the `settings` stream
projection. Request bodies are JSON of at most 1 MiB. A policy refusal answers
409 with its `code`; any other failure answers 422 with code `settings_failed`
and a fixed message, and the detail goes to the console's log.

### Change a personal preference

Call `agentflow_config` with `{"operation":"autonomy"}` to read the effective
rules and the current `user_revision`. To make local commits automatic, use
the returned revision in a second call to `agentflow_config`.

```json
{
  "operation": "preview_personal",
  "user_revision": "<revision from autonomy>",
  "patch": {"actions": {"commit": "auto"}}
}
```

Review the before and after values. Once the developer approves, call
`agentflow_config_apply` with the same revision and patch and the token from the
preview.

```json
{
  "operation": "save_personal",
  "user_revision": "<revision from autonomy>",
  "patch": {"actions": {"commit": "auto"}},
  "confirm_token": "<token from preview_personal>"
}
```

A patch can change `local`, `remote`, `window` and individual `actions`.
Omitted fields keep their existing values. For example,
`{"actions":{"commit":""}}` returns the commit setting to inheritance.
Agentflow uses the current on-disk policy to review the change. If another editor
updates the personal file, read the new revision and preview your patch again.

### Publish a repository change

1. Call `agentflow_config` with `{"operation":"list"}` to see the registered
   files and provider settings. Use `read` with `path: ".agentflow/config.yml"`
   for the current source and digest. Managed and credential-bearing sources
   appear in the inventory with their contents withheld.
2. For a checkout using GitHub Issues for task management, the following
   `agentflow_config` call sets the search limit to 25. Substitute the source
   and digest from `read`. `value` accepts the JSON type from the setting's
   schema.

   ```json
   {
     "operation": "compose",
     "path": ".agentflow/config.yml",
     "base_digest": "<digest from read>",
     "content": "<source from read>",
     "role": "task_management",
     "edit": "set",
     "setting": "search.limit",
     "value": 25
   }
   ```

3. Preview the result with `agentflow_config`. Copy the edited `content` returned
   by `compose` and retain the original digest through successive edits.

   ```json
   {
     "operation": "preview",
     "path": ".agentflow/config.yml",
     "base_digest": "<digest from read>",
     "content": "<edited source from compose>",
     "title": "chore: adjust issue search limit",
     "mode": "draft"
   }
   ```

4. Review the diff, effective settings and publication destination. After
   approval, call `agentflow_config_apply` with `operation: "publish"`, the same
   path, digest, source, title and mode, and the returned `confirm_token`.
   Supply a conventional title that follows the checkout's commit rules. If the
   proposal includes a `task_ref`, include it in both calls. The default mode is
   `draft`. Request `direct` explicitly to apply the reviewed change to the
   default branch through GitHub's checks and review rules.

Use `compose` with `edit: "remove"` to inherit a provider setting, or
`edit: "select"` to stage a provider switch. Use `stage_autonomy` with a
`patch` to stage repository ceilings. For example, send this to `agentflow_config`
to enable automatic PR publication for eligible personal preferences.

```json
{
  "operation": "stage_autonomy",
  "base_digest": "<digest from read>",
  "content": "<current configuration source>",
  "patch": {"allow_auto_pr_publication": true}
}
```

Preview and publish the returned source through the same repository review
flow. This field belongs to the repository. The personal `push`,
`pr_open_draft` and `pr_open` choices determine which PRs a developer
can publish automatically. [PR publication policy](operations.md#pr-publication-and-its-branch-push)

For other registered editable sources,
supply the complete edited file to `preview`. Each repository publication
covers one file. Use `readiness` to check the providers configured in the
current checkout.

For an approval handoff, the prompt owner records consent for the exact
preview. Another worker can apply that same request with the approved
operation ID as `confirm_token`. A change to the reviewed inputs or an expired
request requires a fresh preview. [Approval handoff](operations.md#prepare-and-apply-an-operation)

## Follow an effective setting back to its source

**Providers** and **Autonomy** are groups of the **Settings** page
([design](design/ui/settings.md)). Each setting has its own control, edits are
saved together from one Save bar, and **Check connections** is at the end of
the page. [Change settings as one save](#change-settings-as-one-save) gives the
rules of a save.

Open **Providers** (`agentflow ui --screen providers`) and choose a role, or
open a role directly with `--role task_management`. For example, open task
management to see which provider receives task operations, what its search
limit is, and which source supplied it. Agentflow uses the same resolver as the
CLI. Starting with compiled defaults and applicable legacy values, it applies
release definitions, repository provider definitions, inline repository
settings, then user provider definitions. A user override can therefore hide a
team change on this workstation.

Use **Check connections** to run the existing headless setup checks against
the current checkout. The results identify which providers are ready, what
needs attention, and which connections need verification inside the agent
client. Run the check again after updating your checkout.

A list such as GitHub Issues `labels` has one row for each entry: choose
**Add entry** for another. A map is a table of keys and values. Branch and file
fields offer names from the local checkout.

Choosing another provider for a role changes its settings with it: the review
lists what the save removes and keeps. A switch routes future operations once
the new configuration is in use. Existing provider records stay at their
source. The console does not migrate data automatically and has no
per-repository scope selector.
See [provider definitions and precedence](providers.md#provider-definitions).

## Set approval preferences and ceilings

Open **Autonomy** (`agentflow ui --screen autonomy`) to see the rule for each
action, where its value comes from and the repository ceiling that limits it.
Search the page for an action by name, such as `commit`.

Your personal preferences and the repository's ceilings are settings like any
other. Change a control, then choose **Review and save**. A personal change is
saved to the Agentflow user configuration on this workstation; the repository
ceilings still apply. A repository change goes to a draft pull request by
default, to the default branch or to this worktree. The review marks each
change that loosens the policy, and you tick it before the save. Automatic
publication of a draft or ready PR with its branch push is a repository
setting (`allow_auto_pr_publication`) and is reviewed the same way.

A setting that is not set says which value it uses instead. The approval
window takes a duration from `1m` to `1h`. The personal window defaults to five
minutes. A repository can set a shorter maximum. **Discard** drops the edits
that are not saved, and **Undo** reverses the last save.

## Edit and publish a repository file

1. Open **Files**, or the flow editor with
   `agentflow ui --screen configuration`. Files lists the registered files:
   repository settings, provider definitions, release units, flow maps, task
   templates, document mappings and deployment environments. A file the console
   cannot edit is shown read-only, with the reason. Use `agentflow init` to set
   up a repository that does not yet have configuration.
2. Edit a value in its field. A text, a switch, a number or a choice has its
   own control; a list, a map or a text of several lines is edited as JSON. A map
   that takes other keys has **Add property**, and an optional value has
   **Remove**. A field states its value's configuration-policy rule: a locked
   value cannot be edited, an allow list limits the choices, and an append-only
   list or a required pattern is named. The daemon enforces these rules as
   well. The file's source is shown beside the fields. On **Flow**, select a
   step, a provider or a branch to edit its fields in the side panel. Edits are
   staged in this browser for the worktree until publication or
   **Discard edits**; **Undo** and **Redo** are in the top bar. Keep
   credentials in their credential store. The console withholds sources that
   appear to contain credentials.
3. Choose **Save** in the top bar. Each proposal applies to one file: choose
   the file, enter a conventional commit title and, if appropriate, a qualified
   task reference, and choose the delivery. **Preview change** shows the
   effective setting changes, the source patch and the destination. The
   effective preview reflects this workstation. A concurrent edit or a changed
   checkout requires a fresh preview. Use **Download patch** in the preview to
   save a diff for your usual Git review process.
4. Confirm **Open a draft pull request** for team review, or **Apply to default
   branch** for immediate delivery through GitHub. The publisher verifies the default
   branch and relevant source inputs, creates or recovers a dedicated branch
   and PR, and requests a squash merge when GitHub reports the PR is ready.
   When checks or reviews are outstanding, it requests native auto-merge if
   the repository enables it. Follow the PR link to see what is pending.
   Uncommitted work in the checkout stays local. After merge, update your
   checkout using your normal Git workflow to pick up the team change.

Publication requires matching source and target repositories on github.com,
access to the default branch configuration, and GitHub credentials with the
appropriate branch and pull request permissions. The current repository and
user autonomy settings apply. A repository with remote actions set to
`suggest` can still preview a change. Existing branch rules and required
checks govern when it can merge. The preview lists local workflow triggers.
At publication agentflow checks GitHub Actions and the rules on both branches.
When Actions is active and both branches are confirmed to be unprotected and
free of applicable rules, the publisher requests `[skip actions]` for eligible
push and pull request workflows. Otherwise it uses normal triggers. Other
event types, branch creation and external CI can still run.
[GitHub Actions skip behavior](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs)

## Follow work on the Overview

**Overview** reports the branch, revision, changed paths, configuration
problems and recognized workflow pin. The branch, revision, changes and
configuration problems update on their own while the console is open; the
indicator beside **Resync** shows whether those updates are live, reconnecting,
resyncing or offline. **Resync** reloads the checkout and restarts the live
updates.

**Activity** lists the repository's open GitHub PRs with their checks, review
and merge readiness and the PR each depends on, the issues bound to its
worktrees, and recent commits and blocked or failed hooks. It also shows
GitHub's state: up to date, not connected, unavailable, or rate limited with
the time Agentflow retries. **Approvals** lists the requests that wait for an
answer with the time each has left, and the outcomes of the last 24 hours.
Answer an approval in the agent session or terminal that asked for it. Both
panels update on their own; a changed value is highlighted for two seconds and
announced to screen readers.

**Timeline** is a live feed of the operations run in the repository from the
command line, from agents and from the console. Each operation is one entry
with its steps and their times: requested, waiting for approval, approved, then
applied, failed, suggested only, cancelled or expired. An entry names who ran
it, its worktree, task and branch, and links to the commit, pull request or task
it touched. A failed operation says why in a sentence. An operation that waits
has **Show in Approvals**, which moves to its request. Filter the feed by
worktree, state and origin; it starts with this worktree. **Copy ID** copies the
operation ID, which is on the operation's line in `~/.agentflow/audit.log` and in
`agentflow events`. Old audit lines are deleted: at 10 MiB the log is renamed to
`audit.log.1`, replacing the older one. The feed keeps the 50 newest operations of the last 7 days.
It fills as Agentflow's commands start to record `op.*` events; a command that
does not record them yet does not appear.

If Agent Commander opened the console, **Needs attention** also lists pending
worker questions from this exact worktree. They load with the checkout and
again on **Resync**. Review the question and confirm your
answer to send it to the worker. These operations use the permissions of the
Agent Commander connection that opened the worktree. A remembered browser can
continue editing configuration after that connection expires. To reconnect
worker activity, follow the instruction on Overview to open a fresh local
link from the intended worktree. The flow editor and the Files page also work
with Agent Commander disconnected.

## The console

Agentflow has one console. It is served at the worktree's console address
itself, for example `http://agentflow.localhost/w/agentflow/`. A plain
`agentflow ui` opens its Overview.

The console is desktop only (decided by the owner on 2026-12-05). Use a window at
least 1280 pixels wide. It has no phone or tablet layout.

The console loads every file, fonts included, from the local daemon. It sends
nothing to another host.

### Screens

`agentflow ui --screen NAME` and `agentflow_ui_open` take these names:

| Name | Opens |
| --- | --- |
| `overview` | **Overview**: the checkout, what needs attention, approvals, activity, the timeline and the provider roles. |
| `settings` | **Settings**: a control for every option of your personal settings and the repository's `.agentflow/config.yml`. |
| `providers` | The **Providers** group of Settings. With `--role ROLE` (the tool's `role`) it opens that provider role's group. This is the default for a chat request. |
| `autonomy` | The **Autonomy** group of Settings. |
| `plugins` | **Plugins**: the plugins installed for your user and their state. |
| `harnesses` | **Harnesses**: the ACP harnesses found on this computer, their sign-in state and probes. |
| `ai` | **AI sessions**: sessions, drafts, reports, delegations, compares, history and usage. |
| `configuration` | The flow editor (**Flow**). **Pipeline** and **Files** are beside it. Pipeline shows examples: it is not read from your repository yet. |

Providers and Autonomy have their own addresses in the console: `#providers`,
`#providers?role=task_management` and `#autonomy`. A provider role stays in the
address after a launch and after a navigation sent to the tab, and the
reconnect screen's command names it.

Any other well-formed name is accepted: lowercase letters, digits, `-` and
`_`, starting with a letter, at most 32 characters. The console then opens
Overview and says so, for example “This console has no screen named
“handoff”. Overview is open instead.” `agentflow ui` prints a note with the
list of screens on standard error, and the tool's result carries it as `note`.
A name of another form is refused. The console has no Handoff screen.

### Panels

The console has two panels: the **side panel** on the right (Inspector and Assistant) and
the **bottom panel** (Changes, YAML, Checks, Events, History, CLI and any panel a plugin
adds). Each keeps a strip of tabs on its edge.

- A **pinned** panel sits beside the page and takes its space. Its tab on the strip shows
  selected. **Pin** in its header unpins it: it collapses to its strip and the page takes
  the space back.
- An **unpinned** panel opens over the page from its tab, without moving the page. It
  closes when you press `Esc`, click outside it or move the focus elsewhere. **Pin** in its
  header pins it.
- **Hide** (`x`) closes a panel and keeps its mode. Clicking the open panel's tab closes it
  too.
- Keys: `I` the Inspector, `B` the bottom panel, `A` the Assistant. On a strip, the arrow
  keys, `Home` and `End` move between tabs, and `Enter` or `Space` opens one.
- Drag a panel's inner edge to resize it; double-click it for the default size. From the
  keyboard, focus the grip at the start of the panel's header and use the arrow keys
  (`Shift` for bigger steps), `Home` and `End`; `Enter` gives the default size back.
- The panels' pin, tab and size are kept in this browser across reloads. An unpinned panel
  comes back closed.
- Focus mode (`.`) hides the panels and their strips. The **AI sessions** page has no panels.

[Docks design](design/ui/docks.md)

### Assistant

The side panel has an **Assistant** tab: press `A`, use the chat button on the
rail, or choose **Open the assistant** in the command palette. You ask; a Claude
Agent session that the daemon hosts answers and may use the repository's tools.

- Sending a message starts the session: there is no card to approve. A line
  under the title says where it runs (your main checkout or a task worktree,
  and the branch).
- Answers arrive as they are written, at a steady pace, with a caret after
  the last character; three dots show while the agent has not written yet.
  With reduced motion the text appears as it arrives, with no animation.
- An answer is drawn as markdown: headings, emphasis, lists, quotes, tables,
  links and code blocks. A code block names its language and has a **Copy**
  button; a finished answer has a Copy button under it.
- The agent's reasoning is folded under **Thinking**. Each tool call is one
  quiet row with its state, its name and what it is about; open it to read
  its input and result. The agent's plan is a checklist above the field.
- The conversation follows new text while you are at its end. Scroll up and it
  stays where you put it; **Jump to latest** takes you back. A message you
  send always scrolls to the end.
- Enter sends, Shift+Enter starts a new line, and the field grows to six lines.
- When the agent asks for a permission, a card shows its request and one
  button for each option it offers. Only those options are sent back.
- **Stop** cancels the running turn; your next message continues the chat in
  a new session. **New chat** ends the session and forgets the chat.
- Nothing the agent writes is read as HTML: markup in an answer is shown as
  the characters it wrote. A link is a link only for an `http`, `https` or
  `mailto` address and opens in a new tab; any other address stays text.
  Hidden characters are drawn as marks.

The console talks to the daemon over AG-UI at `api/assistant/run`, with the
same session and request header as every other console request. The design and
wire contract are in [design/ui/assistant.md](design/ui/assistant.md).

### Earlier addresses

The console was once served at `next/` under the worktree's address. That
address, and any address below it, now answers with a permanent redirect (308)
to the worktree's address and keeps the query. The addresses of the earlier
console's own files, such as `app.js` and `style.css`, answer 404.

### Choose a worktree

A clone's plain address, when the clone has several worktrees and no main one,
shows a list to choose from. Each worktree in it opens its console, and a
launch link opens in the worktree you pick. The list's former address
`/_agentflow/next/` permanently redirects to the clone's plain address.

### Source and design tokens

The source is in [`console/`](../console/README.md). `make console` builds the
files the binary embeds (`internal/webui/next/`); they are output and are not committed.
A binary built without them serves a placeholder page; released binaries carry the console.

The console takes its design tokens from the `@agentflow/design-tokens` package.
`console/package.json` installs it by path from
`plugins/design-system/vendor/agentflow-design-tokens-0.1.0.tgz`, and
`make console` builds its style sheet into the embedded files. This keeps both
themes available offline.

For a package upgrade, change the archive in `console/package.json`, run
`make console`, and check the console in light and dark mode.
