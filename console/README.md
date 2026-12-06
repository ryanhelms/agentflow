# The console

This folder holds the source of the agentflow console. It is a React 18 and
TypeScript application, built with Vite. The graph uses React Flow, and the look comes
from the agentflow design system.

`agentflow ui` serves it at each worktree's console address, such as
`http://agentflow.localhost/w/agentflow/`. It is the only console. Its former address,
`next/` under the worktree's address, permanently redirects to the worktree's address.
[Repository console](../docs/repository-console.md#the-console) describes what a user
sees.

The console is desktop only. The owner decided this on 2026-12-05: it runs on a developer's
machine, where the repository is cloned. The smallest supported window is 1280 pixels
wide. There is no phone or tablet layout, and the tests run at 1280 and 1440 pixels.

A launch link names a screen (`agentflow ui --screen NAME`). `src/console/host.ts` maps the
name to a page (`SCREENS`); the Go side keeps the same list (`Screens` in
`internal/webui/destination.go`). A name the console does not have opens the Overview with a
note.

## What is real and what is an example

| Part | In the console served by `agentflow ui` |
| --- | --- |
| Sign-in | Real. It uses the worktree's session and the remembered browser grant. |
| Repository name and branch | Real. They come from `api/state` and then from the event stream. |
| Live events | Real. They come from one event stream per browser, read by `src/console/events/` in a SharedWorker. Nothing polls. |
| AI sessions | Real. Sessions, permissions, drafts, reports, delegations, compares, history and usage follow the repository's live AI state. |
| Settings | Real. Values follow the event stream; the catalog and reader actions are requests to the daemon. |
| Plugins page | Real. Installed plugins and their state follow the event stream. |
| Harnesses page | Real. Detection and sign-in state follow the stream; probes are requested by the reader. |
| Flow and files | Real. The diagram and Files view read repository configuration from the daemon's state and document endpoints. Field edits use its document composition endpoint. The Files view states a value's configuration-policy rule. |
| Pipeline | Examples. |
| SDK page, Components page, plugin creator | Hidden until they show real data. They are in the demo build only. |
| Assistant | Real. The chat posts each turn to the daemon's AG-UI endpoint `api/assistant/run` and answers its questions at `api/assistant/confirm`, `answer` and `cancel` ([contract](../docs/design/ui/assistant.md)). The demo build answers with a scripted stream (`src/console/live/assistant.ts`). |
| Flow editor save | The save dialog previews and publishes one staged repository file at a time through the daemon's existing review and approval flow. The example settings elsewhere cannot be saved. |

## Commands

Run these from the repository root. They need Node 22 or later.

| Goal | Command |
| --- | --- |
| Rebuild the embedded build after a change | `make console` |
| Check types, atomic levels and the build | `make console-check` |
| Run the browser tests on example data | `make console-test` |
| Work on the interface with example data | `cd console && npm ci && npm run dev` |

`make console` writes `internal/webui/next/`. Commit that folder with your change: the Go
binary embeds it, so building agentflow needs no Node. CI rebuilds it and fails when the
committed files differ. Never edit a file under `internal/webui/next/` by hand.

The browser tests use Playwright's own Chromium. Set `AGENTFLOW_TEST_CHROME` to the path of
an installed Chrome or Chromium to use that one, as for the Go browser tests.

## Two builds of one source tree

| Build | Command | Daemon | Output |
| --- | --- | --- | --- |
| Embedded | `npm run build` | The real daemon (`src/console/host.ts`) | `internal/webui/next/` |
| Demo | `npm run build:demo` | A simulated daemon (`src/console/daemon.ts`) | `console/dist/` |

Each build also writes the worktree picker: its page `public/picker.html` and its script
`assets/picker.js` (`vite.picker.config.ts`, from `src/picker.tsx`). The picker draws with the
console's style sheet. The daemon serves it at a clone's plain address (`/`) when the clone
has several worktrees and no main one. Its former address, `/_agentflow/next/`, permanently
redirects there.

`src/main.tsx` chooses the daemon part from the build mode. Both parts have the id
`daemon` and offer the same `DaemonApi`, so the rest of the console does not know which
one runs.

## Layout

```
index.html              the page: one root element, one script
vite.config.ts          the two builds
scripts/
  check-levels.mjs      enforces the atomic levels and writes src/levels.gen.ts
  browser-tests.cjs     tests in Chromium at desktop size (1440 and 1280 pixels wide)
src/
  main.tsx              starts the SDK with its parts and draws the page
  base.css              fonts and the page background
  sdk/core/             event bus, contract catalog, message store, job queues, part loader
  sdk/<part>/           ui, config, diagram, store, stream, assistant, plugins, creator
  sdk/assistant/provider.tsx   the only file that touches CopilotKit (headless hooks, no runtime)
  console/              the console: atoms, molecules, organisms, templates, pages
  console/host.ts       the real daemon: session, api client, event stream
  console/events/       the event stream reader and its SharedWorker (built as assets/event-worker.js)
  console/daemon.ts     the simulated daemon of the demo build
  console/live/example.ts   example data for the screens that read the daemon (demo build only):
                        `#overview` shows the Overview and `#connection` the reconnect help
  plugins/              example plugins (demo build only)
```

## Rules

- **Atomic levels.** A component sits in `atoms`, `molecules`, `organisms`, `templates` or
  `pages`. An import may go to the same level or a lower one. `npm run levels` fails
  otherwise.
- **The daemon's security policy.** The page may load files from its own address only. No
  inline script, no inline style element, no font or script from another host.
  `browser-tests.cjs` serves the demo build under the same policy.
- **One event stream.** Every update from the daemon arrives over the stream. Do not add a
  timer that fetches.
- **No business rules here.** The Go engine decides. React parses input and draws output.
- **Pinned packages.** Every version in `package.json` is exact. The design system packages
  are installed by path from `plugins/design-system/vendor/`, never by name from a registry.
  State the reason for any new package in your pull request.
