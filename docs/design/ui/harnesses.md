# The Harnesses page

The Harnesses page (`#harnesses`) shows the ACP harnesses Agentflow found on this computer:
which are ready, which need attention, what to do about each one and whether you are signed
in. The contract is in the
[ADR](../../knowledge/engineering/decisions/event-driven-platform.md), section "Phase 6".
The page follows [live stream patterns](live-stream.md) for everything it shows.

| File | Holds |
| --- | --- |
| `console/src/console/organisms/HarnessesScreen.tsx` | the page (`#page-harnesses`): the groups and cards, and when a probe or a check is sent |
| `console/src/console/screens/harnesses/model.ts` | the state reader, the tags, sentences and codes, and the command checks |
| `console/src/console/screens/harnesses/part.ts` | the probe and check requests, as commands of the `harnesses` part |
| `console/src/console/screens/part.tsx` | registers the page as the `harnesses` screen, which gives it its rail entry |
| `console/src/console/classic.css` | every rule of the page (`hn-`), tokens only |

## Everything shown comes from the stream

Every value is the repository's `harnesses` state on the event stream (`HarnessesState` in
`internal/webui/projection_harnesses_state.go`): the daemon's last detection report. Nothing
polls. The page sends two requests, and neither answer carries harness data:

| Request | When | Body |
| --- | --- | --- |
| `POST api/harnesses/probe` | **Probe now** in the header, or on one card | `{}` for every harness found, `{"ids":["<id>"]}` for one card |
| `POST api/harnesses/check` | the window gets focus or becomes visible again while the page is open, at most once every 10 s | `{}` |

The page edits nothing. Automatic probes, the sign-in check and harness overrides are on the
Settings page, group `ai`; the header links there (`#settings?group=ai`). The page runs
two kinds of command, and only when the reader asks: the install of a harness ("Installing
from the page") and a sign-in ("Signing in from the page"). The page never needs a command
copied: where Agentflow does not run one, it says why in one sentence ("Where Agentflow does
not run it"), and a setting is a link to its control on the Settings page.

## The header

The **Detection** panel is above the groups.

| Part | Shows |
| --- | --- |
| Summary | "8 harnesses found · 3 ready · 5 need attention. Checked at 14:02." **5 need attention** is a button that moves focus to the Needs attention heading, which can be several screens down |
| **Probe now** | probes every harness found; the line beside it says what a probe is doing |
| Registry copy | the pinned registry commit (12 characters; the full commit is the tooltip), its date and the number of agents |
| Automatic probes | **On** or **Off**, what that means, and the Settings link |
| Problems | definitions Agentflow refused: the ID, the layer, the message and the code |
| PATH entries skipped | folders of PATH that Agentflow does not search, each with its reason, in a closed `<details>` |

## Two groups

| Group | Holds |
| --- | --- |
| **Ready** | `native` and `adapter_installed` with a probe that answered (`probe.code` `ok`, status `ok` or `cached`) |
| **Needs attention** | every other harness in the state, including one that was found and not probed yet |

Cards keep the server's order inside a group. `not_installed` is not part of the state; one
that arrives anyway is left out. A card is built once and then updated in place. When a
probe moves it to the other group the same card moves, so focus, open details and running
highlights survive.

## One harness, one card

| Part | Shows |
| --- | --- |
| Head | the harness's own mark when the registry has one, otherwise the kind icon (see "The mark"); the name with a state mark, **Probing** while it is probed, and the state tag |
| Facts | the ID, the kind (its meaning is the tooltip), "Version 0.71.1" or "Version not reported", and "Registry lists 0.72.0" when it differs |
| Description | the registry's description |
| Runs, Found at, Base CLI | the command and its arguments, the path (`~/…`), and for an adapter its base CLI and where it is |
| Fix | Agentflow's text for the state, then **Install** or **Update** with the command it runs when the report offers an install (`fix.runs`, see "Installing from the page"), otherwise the command with **Copy**, and the link. A ready harness has none. For a harness that was never started, see "A harness that was not probed" |
| Sign-in | the verdict, when it was checked, and **How to sign in** with each method |
| Notes | `registry_env_ignored`; "The ACP registry has quarantined this agent", with `quarantine_reason` after a colon when the report sends one; or a note's own text |
| Detection details | the state and its code, the probe result and time, the layers that define the harness, the ACP protocol version and agent, what it supports and what it does not |
| **Probe now** | probes this harness (not shown for an adapter that is not installed). The line beside it says why it waits |

The page draws its own icon per kind, in CSS: a prompt in a window for `native`, a part
attached to a window for `adapter`. No registry icon is loaded, and the page loads no image.

## States

The tag's text carries the state; the tone, the card's left keyline and the mark's shape
repeat it.

| State, probe | Tag | Tone | Mark |
| --- | --- | --- | --- |
| `native` or `adapter_installed`, probe answered | Ready | `--ok` | filled circle |
| found, probe `none` | Not checked yet | neutral | hollow circle |
| found, probe `refused` | Not probed | neutral | hollow circle |
| found, probe `failed` (`timeout`, `exited`, `launch`) | Probe failed | `--warn` | half-filled circle |
| `needs_auth` | Sign-in needed | `--warn` | half-filled circle |
| `adapter_available` | Adapter not installed | `--warn` | half-filled circle |
| `incompatible` | Incompatible | `--bad` | filled square |
| a state this console does not know | Unknown state | neutral | hollow circle |

The fix text is Agentflow's own template from the report (`fix.text`). When a report sends
none for a harness that is not ready, `meaning()` in `screens/harnesses/model.ts` supplies one sentence
for the state and code. Add a sentence there, and a row to `PROBE_CODES` and `AUTH_CODES`,
when a lane adds a code.

## A harness that was not probed

A harness that was found and never started (probe `none`, or refused with `needs_person`)
needs one thing: a probe. Its fix box holds the card's own **Probe now** button instead of
the terminal command from the report. In "Automatic probes are off. Probe it yourself, or
turn them on." the words "turn them on" link to the Settings group `ai`. The sign-in line
then shows only "Sign-in not known", because why it is not known is what the fix box says.
Without live detection the button is not there and the command shows.

## Sign-in: signed out is not "not known"

The sign-in check answers one of three things, and the page keeps them apart by label,
sentence and mark shape:

| Verdict | Label | Mark | Sentence |
| --- | --- | --- | --- |
| `signed_in` | Signed in | filled circle, `--ok` | none |
| `signed_out` | Signed out | hollow square, `--warn` | "Its own status command says you are not signed in." |
| `unknown` | Sign-in not known | dotted circle | why, from the code: no verified check, an environment variable may sign you in, checks are off, and so on |

"Sign-in not known" never reads as a fault. For `env_credential` the sentence is "You may be
signed in with an environment variable; agentflow cannot check that." When the fix already
says it, it is not repeated.

**How to sign in** lists the harness's sign-in methods. A `terminal` method shows its command
with **Copy**. A method marked `unsafe`, or whose command does not pass the page's own check,
shows no command and says to start the harness yourself. The check is a second line of
defence behind the report's (`signInCommand` in `screens/harnesses/model.ts`): no `; | & $ < > ( )`,
backtick, quote or line break, and no variable in front whose name is lowercase or changes
which program runs, what it loads or what it trusts (`PATH`, `LD_*`, `DYLD_*`,
`NODE_OPTIONS`, the proxy and certificate variables and the rest of the ADR's list). It
applies to sign-in commands only; a fix command is Agentflow's own template. An `agent` method says to start the harness and use its own login. The
list is open when the harness needs a sign-in and closed otherwise; your own toggle stays
until that changes. The section is not shown for an adapter that is not installed.

## Probe now

A probe starts each harness once, sends ACP `initialize`, and runs the harness's verified
sign-in status command where there is one. The console allows one probe a minute.

1. The click sends the request. The line beside the header button reads "Probe requested.
   The results arrive here."
2. When the state lists IDs in `probing`, their cards show the **Probing** tag and the line
   reads "Probing Cursor…" or "Probing 3 harnesses…".
3. The result arrives as a new state. Then the line counts down: "You can probe again in
   42 s."

While a probe runs or the minute has not passed, every probe button has `aria-disabled`
and stays in the tab order; pressing one announces the line instead of sending a request.
The same line shows beside each card's button, which names it with `aria-describedby`, so
a dimmed button always has its reason next to it.
The countdown follows "Countdowns" in `live-stream.md`: one timer, once a second, only
while it counts and the page is open. When the console refuses a probe, its message shows
as text under the button and the buttons work again.

## The mark

A harness that the pinned ACP registry describes shows the registry's icon for it in the
card's head: a small drawing in one colour, which the registry requires to use
`currentColor`. The `harnesses` state lists the IDs that have one (`icons`), and the page
loads each from the console's own address, `harness-icons/<id>.svg`.

The file is a third party's, so the page never puts it in the document. The mark is an empty
`span` (`.hn-logo`, `aria-hidden`) filled with the text colour and cut out with the icon as
a CSS mask. In a mask a browser runs no script and follows no address inside an SVG, and the
mark takes the theme's colour, forced colours included. The name beside it stays the label.

A harness you or a plugin defined, one whose ID is not in the list, and one whose ID is not a
plain ID keep the drawing of their kind and ask for no file. The marks are the trademarks of
their owners and are shown only to identify each harness.

## Installing from the page

When the report offers an install (`fix.runs`), the fix box has **Install**, or **Update**
for a harness that is too old, with the line "Runs `<command>`" under it in place of the
command box and **Copy**. The reader never copies an install command.

The button opens a native modal `<dialog>` in the middle of the page (`#harness-install`),
named "Install <name>". It holds one sentence on what happens, a terminal-like log
(`<pre role="log">`, focusable, monospace) that starts with `$ <command>`, a state tag, and
the controls:

| State | Tag | Controls |
| --- | --- | --- |
| Opened | Not started | **Run**, **Cancel**. Nothing has run and nothing was sent |
| Asked or running | Running · 12 s | **Stop**, **Hide**, and "The install keeps running when you hide this." The log follows the output and keeps its place when the reader scrolled up |
| Ended | Installed, Did not install or Stopped | the result sentence, the exit code and time in the log, **Close**, and **Run again** unless it installed |

**Run** sends `POST api/harnesses/fix` with the harness ID and the command that was shown.
Everything after that comes from the stream: the `harnesses` state carries `fix` with the
status, the newest 400 lines, how many earlier lines were dropped ("… 516 earlier lines not
shown") and the result. **Stop** sends `fix/cancel`. Closing an ended install sends
`fix/dismiss`, which forgets it. Hiding a running one sends nothing, and the card's button
then reads **Installing… Show progress**; after a failure it reads **Show result**.

One install runs at a time. While it does, the other cards' Install buttons have
`aria-disabled`, say "Another install is running." beside them, and announce that when
pressed. A refused request shows "The install did not start." with the console's message
in the dialog, which stays ready. The end of an install is announced once.

Output is text: the page sets it as text content, so markup in it is shown, not drawn, and
spacing is kept. The log's cursor blinks only while it runs and not with reduced motion.

## Signing in from the page

A harness that needs a sign-in shows **Sign in** in its fix box when the report says agentflow
can run it (`fix.kind` `sign_in` with `fix.runs`); the command stays in its Copy box beside the
button. A terminal method of the harness gets its own **Sign in** when its `runs` is set. Both
open the install dialog, titled "Sign in to <name>", with the same controls, and send the same
`POST api/harnesses/fix` with `kind: "sign_in"` and, for a method, its `method`.

The dialog says that agentflow cannot type into the command. The first https address in the
output becomes the link "Open the sign-in page" (opens in a new tab), and the address is still in
the output as text. The tags read Running, Signed in, Did not sign in and Stopped. When a sign-in
worked, the daemon drops its output from the state. One install or sign-in runs at a time.

When an install ends with the harness needing a sign-in that Agentflow can run (`fix.kind`
`sign_in` with `fix.runs` in the new state), the ended dialog offers **Sign in to <name>** beside
Close. It dismisses the finished install and opens the sign-in dialog for the same harness, with
the same consent step: nothing runs until **Run**.

## Where Agentflow does not run it

Each case below stays a job for the person, with its reason in the fix text (`noInstallWhy` in
`internal/harness/fix.go`) or beside the method. The reason is always a trust rule, never "not
supported".

| Case | Why, as the page says it |
| --- | --- |
| A harness from a plugin or `ai.harnesses.overrides` (no registry entry) | Agentflow installs only harnesses of its pinned ACP registry: a definition from a plugin or your overrides is not trusted to say what to run. A definition has no package field, and adding one would let a plugin choose code Agentflow runs, so it stays that way |
| Windows | npm and uv are command scripts there, which Agentflow never starts |
| No usable agentflow home | there is no folder to install into |
| The registry does not pin a version | Agentflow runs only a pinned package |
| The registry offers a download | Agentflow does not download or unpack programs (see "Binary downloads: owner decision") |
| A terminal sign-in method with no **Sign in** button | Agentflow starts no shell, so it runs only a plain command from a program it found at a full path, never on Windows; what a harness advertises is not trusted further |
| A probe that timed out | not a command: the fix links to the probe timeout on the Settings page |

A sign-in method of a plugin's or a person's harness runs like any other, because it is never
read from the definition: it is what the running harness advertised, and it runs only when its
command passes the same word-list rules and the file is the one detection found.

## Binary downloads: owner decision

Some registry entries ship only a binary archive per platform (23 entries, 135 platform targets
in the pinned copy). Not implemented: the page shows the archive link and the SHA-256, and the
fix text says why. What the registry carries today:

- `sha256` is optional in the schema. 98 of the 135 targets have one; 37 targets, in 7 entries
  (`cursor`, `cortex-code`, `devin`, `corust-agent`, `junie`, `stakpak`, `vtcode`), have none.
- Archives are `.tar.gz`, `.zip`, `.tar.bz2`, a bare executable or a raw binary. All are readable
  with the standard library (`archive/tar`, `archive/zip`, `compress/gzip`, `compress/bzip2`,
  `crypto/sha256`, `net/http`): no new dependency.
- 93 targets are on `github.com`; the others are on seven vendor hosts (for example
  `downloads.cursor.com`, `dl.google.com`, `static.devin.ai`).

The design, if approved: the daemon builds a `DownloadPlan` from the pinned entry alone (URL,
`sha256`, size limit, destination `~/.agentflow/tools/bin/<id>/<version>/`, the one file that may
be executable). The dialog shows the URL, the host, the size limit, the SHA-256 and the files
that will be written before **Run**, and the request sends back the shown plan, as an install
does. The download is HTTPS only (redirects stay on HTTPS and are shown), limited in size and
time, checked against the SHA-256 before anything is unpacked, and unpacked by agentflow's own
code: no absolute path, no `..`, no symlink or hardlink, no device, a limit on entries and total
size, mode 0600 or 0700 for the one binary named by `cmd`, and nothing from the archive run
during the install. It is written to a temporary folder on the same filesystem and renamed into
place. The first probe is the first time the program runs, and only as a person's request.
Tests use an `httptest` TLS server and in-memory archives, never the network.

What needs the owner: an install by download makes the machine send an HTTPS request to the
registry's URL (the host sees the IP address and user agent), as npm and uv installs also do to
their registries. Options:

1. **Checksummed only (recommended).** Offer the download only for a target with `sha256`
   (98 of 135). The rest stay copy-only with the reason. Nothing unverified is ever run.
2. **Also unchecksummed, with a shown warning.** Adds the 7 entries, but an unverified download
   is code from the network with no integrity check beyond TLS.
3. **Stay as it is.** Binary harnesses are installed by the person.

The one question: may Agentflow download an archive from a registry-pinned HTTPS URL when the
person presses Install, for targets that carry a `sha256`?

## State text is text

Names, descriptions, fix text, sign-in methods, paths, notes, problems and skipped folders
come from the registry, from harnesses and from files on disk. They are drawn as
text, cut to one line, stripped of control and bidirectional characters and
bounded. Backticks in fix text mark a command name; the span becomes a `<code>` element
whose content is again text.

A command is offered to copy only when it is one line of at most 512 characters without
control or bidirectional characters, exactly as sent; otherwise it is not shown. A fix link
is made only from an absolute `https` address without credentials; its text is the address
itself, and it opens in a new tab. Only an ID of the form `^[a-z][a-z0-9-]{0,63}$` is sent in
a probe request.

## Page states

| Case | The page shows |
| --- | --- |
| Before the first snapshot | "Waiting for live updates…" |
| Live, but no `harnesses` state | "The live stream has no harness state for this repository yet. …" |
| The daemon runs no detection (`detector: false`) | an error notice that says the console was started by an older Agentflow, which this page cannot restart, and to update and open the console again; no command box, no probe button, no check request |
| Nothing found | the panel **No ACP harnesses found on your PATH**: the page already lists every registry harness, installed or not, so it says detection has nothing to show, and offers **Look again** (the page's own check request, answered with no data) and a link to Harness overrides in Settings. No command to copy |
| Nothing ready, or nothing needs attention | a sentence in that group |
| Automatic probes off | **Off** in the header; unprobed harnesses read **Not checked yet** or **Not probed** with their fix |
| A probe is running | **Probing** on its cards and the line beside **Probe now** |
| Offline with values | the last values and a `.live-note` |

## Accessibility

- The groups are sections with `h2` headings; each card is a list item named by its `h3`;
  sign-in is an `h4`. Details are native `<details>`, **Copy** and **Probe now** are
  buttons, and Settings is a link.
- A command box can take focus, so a keyboard user can scroll a long command. It has
  `role="group"` and a name ("Fix command", "Sign-in command").
- When the card that holds focus is removed, focus moves to the page title. A card that
  moves between the groups keeps focus.
- Changes are announced through `#live-announcer` while the page is open: a harness found
  or gone, a new state or sign-in verdict, a finished probe, and the end of detection. At
  most three changes, then "and 2 more changes". The first snapshot is not announced.
- State never depends on colour alone. Reduced motion and forced colours are handled as in
  `live-stream.md`.

## In the console

`HarnessesScreen` is the `harnesses` page of the `screens` part
(`console/src/console/screens/part.tsx`). It is fed like the other repository panels: it
reads the `harnesses` state with `useWireState('harnesses')` and the stream's status from
the `daemon` part's store (`console/src/console/host.ts`), and it sends its two requests
through the `harnesses` part. It announces and checks only while it is the open page of a
connected console. The `harnesses` state has no topic: it rides in the repository's frames
(ADR, "Phase 6 harnesses projection").

`harnesses` is a console screen, so `agentflow ui --screen harnesses` and the reconnect
screen's command open it (`internal/webui/destination.go`).

## Tests and the fixture

`go test ./internal/webui -run TestNextHarnessesBrowser` runs
`testdata/next/screens-harnesses.js` in a browser (set `AGENTFLOW_TEST_CHROME`) against a
scripted stream and fake endpoints. It covers the reader, both groups, every state and
sign-in verdict, the fix and sign-in commands and **Copy**, the probe and check requests
and their limits, a card that moves and keeps focus, hostile state text, every page state,
and that nothing is sent while the page only shows. No test starts a harness.

`go test ./internal/webui -run TestNextHarnessInstallBrowser` runs
`testdata/next/harness-install-test.js` the same way: the Install button in place of the
command, the dialog before, during and after an install, the one request **Run** sends,
output as text, hiding and reopening, **Stop**, a refused request, a failed install and
**Run again**. The package manager is never started: the fixture's endpoints only record.

`go test ./internal/webui -run TestNextHarnessLogosBrowser` runs
`testdata/next/harness-logo-test.js`: the mark as a mask from the icon route, in the text
colour, with no image or SVG element in the page, and none for a harness the state does not
name.

`testdata/harnesses/demo.js` writes the frames and answers **Probe now** for the review
matrix (`TestNextUIReviewBrowser`), which audits the filled page, `view=empty` for nothing
found and `view=manual` for automatic probes off.

## Phase 11 changes

- One sign-in command per task: when the card's fix gives the sign-in command Agentflow checked, a terminal
  method under "How to sign in" points to it and shows no command of its own.
- A method's kind reads "A terminal command" or "Inside the harness".
- A problem row ends "Reason code CODE.".
- Agentflow's fix text is shown with the product's name capitalised before a verb.
- In forced colours a state mark keeps its fill and the harness icon its strokes.
- `ambiguous_name` has its own sentence when Agentflow sends no fix text.
- "Harness detection stopped" is said first, before the other changes of that moment.
