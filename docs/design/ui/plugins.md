# The Plugins page

The Plugins page (`#plugins`) shows the plugins installed for your user: what each one
is, whether it runs, what it adds and what it may do. The timeline shows the notes plugins
attach to operations. The contract is in the
[ADR](../../knowledge/engineering/decisions/event-driven-platform.md), section "Phase 5".
The page follows [live stream patterns](live-stream.md) for everything it shows.

| File | Holds |
| --- | --- |
| `console/src/console/organisms/InstalledPlugins.tsx` | the page (`#page-plugins`): the cards, the countdown and the approve command |
| `console/src/console/screens/plugins/model.ts` | the state reader, the tags, sentences and codes, and the form of the approve command |
| `console/src/console/organisms/ApprovalsPanel.tsx` | the approve command on a plugin's request in the Approvals panel |
| `console/src/console/screens/part.tsx`, `console/src/console/organisms/Rail.tsx` | the rail entry and its count |
| `console/src/console/organisms/Timeline.tsx` | plugin notes under a timeline operation |
| `console/src/console/classic.css` | every rule of the page (`pg-`) and of the notes, tokens only |

## The page sends no request

Every value is the repository's `plugins` state on the event stream (`PluginsState` in
`internal/webui/projection_plugins_state.go`). Nothing polls, and the page has no endpoint.

| Action | How |
| --- | --- |
| Enable or turn off a plugin | a link to its Settings group, `#settings?group=plugins.<id>`. The setting `personal:plugins.<id>.enabled` is saved through the Settings review. |
| Install | the command `agentflow plugin add PATH`, shown with a **Copy** button |
| Remove | the command `agentflow plugin remove <id>`, on the card under **Installed files and removal** |

The page never has an install, remove or enable button of its own (ADR, phase 5 decision 3).

## A plugin runs as you

A standing note sits above the cards on every state of the page: "A plugin runs as you and
is not sandboxed." It says that a process plugin can read your files and use the network,
and that the permissions on a card limit what a plugin does through Agentflow, not what its
program does by itself. Do not hide it or move it below the cards.

## One plugin, one card

Cards are in the server's order (by ID). A card is updated in place, so focus, open details
and running highlights survive an update.

| Part | Shows |
| --- | --- |
| Head | the name with a state mark, and the state tag |
| Facts | the ID, the version, the tier (its meaning is the tooltip) and "Running since 14:02" |
| Description | the plugin's own description |
| Detail | one sentence on what the state means and what to do, when there is something to say |
| Enabled | **Enabled** or **Turned off**, "Turned off in this repository", and the Settings link: **Enable in Settings** (primary) or **Open its settings** |
| What it adds | each handler with the events it reacts to, the commands it runs and whether it adds timeline notes; each permission rule with its deny message |
| What it may do | the granted permissions: receive events, publish events, run commands |
| Since the daemon started | events delivered, failed deliveries, events dropped, commands run, annotations added |
| Waiting for your approval | the plugin's open approvals, each with the approve command (see below) |
| Recent failed deliveries | the plugin's dead letters, newest first: event type, reason, time, event ID |
| Installed files and removal | the content hash, the install time and the remove command |

Dead letters of a plugin that is no longer installed are listed in their own panel below
the cards. The state holds the 20 newest letters of all plugins.

## States

The tag's text carries the state; the tone, the card's left keyline and the mark's shape
repeat it.

| State | Tag | Tone | Mark | Detail |
| --- | --- | --- | --- | --- |
| `installed` | Not enabled | neutral | hollow square | "Installed and turned off. It does nothing until you enable it." |
| `starting` | Starting | neutral | hollow circle, pulsing | "Agentflow is starting it." |
| `running` | Running | `--ok` | filled circle | none, or that it is turned off in this repository |
| `degraded` | Degraded | `--warn` | half-filled circle | "Running, but it missed health checks. Agentflow restarts it if this continues." |
| `backoff` | Restarting | `--warn` | hollow circle, pulsing | "Its program exited. Restarts in 41 s (at 14:02:10). Restart 3 of 5 in 10 minutes." |
| `failed` | Failed | `--bad` | filled square | why, and what starts it again |
| `stopping`, `stopped` | Stopping, Stopped | neutral | hollow | "Turned off." or "Stopped with the daemon." |
| empty (no host) | Not running | neutral | hollow square | "The plugin host is not running, so this plugin does not run." |

The restart countdown follows "Countdowns" in `live-stream.md`: one timer, once a second,
only while a plugin waits to restart and the page is open. A tick is never highlighted or
announced.

Lifecycle and dead letter codes are fixed identifiers. `CODES` and `LETTER_CODES` in
`screens/plugins/model.ts` hold a clause for each known code; an unknown code that looks like an
identifier is shown as "reason code x", anything else as "the reason is not readable". Add
a clause when a lane adds a code.

## Plugin text is text

A plugin's name, description, extension names, deny messages and annotation text are
untrusted. They are drawn as text, cut to one line, stripped of control characters
and bounded. Event patterns, event types and command names are shown only when they look
like identifiers. The Settings link is built from the plugin's ID, never from a field of the
state, and only for an ID of the manifest's form.

## Timeline annotations

`TimelineOperation.Annotations` are shown under the operation's steps, oldest first, at most
five. Each note starts with "Note from plugin <id>" or "Warning from plugin <id>", so its
text is never read as Agentflow's own. A URL becomes a link only when it is an absolute
`https` address without credentials; the link text is its host and the plugin's ID
("ci.example.com (link from plugin timeline-notes)"). A new note is highlighted like a new
step and is not announced.

## Page states

| Case | The page shows |
| --- | --- |
| Before the first snapshot | "Waiting for live updates…" |
| No plugins | the panel **No plugins installed** with the install command |
| The plugin host did not start (`host: false`) | an error notice, and the installed plugins as **Not running** |
| Offline with values | the last values and a `.live-note` |
| Live, but no `plugins` state | the last values and "The live stream has no plugin state for this repository yet." |

## The rail entry

The **Plugins** entry shows how many plugins are degraded, restarting or failed, as a number
with a sentence for screen readers (", 2 plugins need attention"). It follows the stream on
every page.

## Accessibility

- Each card is a list item named by its plugin's name; its parts have headings.
- The Settings control is a link, **Copy** is a button, and the details are native
  `<details>`. Everything works from the keyboard, and focus is always visible.
- When the card that holds focus is removed, focus moves to the page title.
- Changes are announced through `#live-announcer` while the page is open: a plugin that is
  installed, removed, enabled, running, degraded, restarting, failed or stopped, and new
  failed deliveries. At most three changes, then "and 2 more changes".
- State never depends on colour alone. Reduced motion and forced colours are handled as in
  `live-stream.md`.

## In the console

`InstalledPlugins` is the `plugins` page of the `screens` part
(`console/src/console/screens/part.tsx`). It is fed like the other repository panels: it
reads the `plugins` state with `useWireState('plugins')` and the stream's status from the
`daemon` part's store (`console/src/console/host.ts`). `plugins` is a console screen, so
`agentflow ui --screen plugins` and the reconnect screen's command open it
(`internal/webui/destination.go`).

The `plugins` state has no topic: it rides in the repository's frames (ADR, phase 5
decision 10). The console adds one topic for this phase, `*/*/plugin.annotation.added`,
because a plugin's note is not an `op.*` event and must reach the timeline by itself.

## A plugin's write waits for you

A plugin's write runs only after a person approves it. An open approval whose
`requested_by` is `plugin:<id>` shows the command `agentflow plugin approve <operation ID>`
with a **Copy** button in two places: on the plugin's card, under **Waiting for your
approval**, and on its row in the Approvals panel, which then reads "Asked by plugin
<id>". Neither place has an Approve button: you run the command, or an agent session does.

The command is shown only for an operation ID of the form `op_` and 32 hex characters and
a plugin ID of the manifest's form, because it is text you copy into a shell. An approvals
state without `requested_by` shows no command, and the rest of the panel is unchanged.

## Tests and the fixture

`go test ./internal/webui -run TestNextPluginsBrowser` runs
`testdata/next/screens-plugins.js` in a browser (set `AGENTFLOW_TEST_CHROME`) against a scripted stream. It covers the cards,
every page state, live changes, the countdown, the Settings link, the commands, hostile
plugin text, that the page sends no request, the approve command on the card and in the
Approvals panel, and the timeline annotations, including one that arrives with no `op.*`
event.

`testdata/plugins/demo.js` writes the frames for the review matrix
(`TestNextUIReviewBrowser`), which audits the filled page, `view=empty` for no plugins,
`view=host` for a daemon without a plugin host and `view=held` for a personal `config.yml`
that cannot be read.

## Phase 11 changes

- **`held`** (the personal `config.yml` cannot be read): a notice above the cards in Agentflow's words. What Agentflow
  reported can quote the file, so it is shown as data in a box of its own. While it lasts, a card reads "On or off: not
  known" and its link reads "Open its settings". The page announces the state first, when it begins and when it ends.
- **`daemon_restarted`** on a plugin's request: the card and the Approvals panel say that approving runs nothing and that
  the command refuses and cancels the request. The row's tag is "Daemon restarted", and the request is not counted as waiting.
- A plugin's approve command wraps; it never scrolls sideways.
