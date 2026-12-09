# How a real-data screen is built in the React console

Ryan decided on 2026-12-05 that every screen ported from the original console is rewritten
as typed React before the original is removed. This note says how. It follows the event
ADR ([event-driven-platform.md](../../knowledge/engineering/decisions/event-driven-platform.md)):
the daemon owns the read models (projections), the console only draws them, and every
update arrives over the event stream.

## The path of one update

```
daemon projection (Go struct)
  -> SSE stream, one per browser        console/src/console/events/stream.ts
  -> host part: session, stream, api/   console/src/console/host.ts
  -> typed contract and decoder         console/src/console/contracts/wire.gen.ts
  -> view model (pure function)         console/src/console/screens/<screen>/model.ts
  -> React components by atomic level   atoms, molecules, organisms
  -> registered as a screen             the console.screen seam
```

The reader's actions go the other way through one door: a typed command on the screen's
part calls `host.request`, which sends it to `api/` with the session in a header.

## Rules for a converted screen

1. **It reads typed state only.** `useWireState('plugins')` returns the generated
   contract type, or null while the stream has sent nothing. No component reads free JSON.
2. **The contract comes from the Go struct.** `wire.gen.ts` holds one interface and one
   decoder per Go struct, written by `internal/webui/console_contracts_test.go`. A decoder
   ignores unknown fields and gives a missing field its empty value, as the original
   console does. The file is output and is not committed: `make console` writes it
   (`TestConsoleContractsAreGenerated`) before the type check, so the build fails when a Go
   struct changes and the console does not follow; `TestConsoleContractsDecode` sends every field through the
   decoders and compares the result with the Go value.
3. **Logic is a pure function.** Sorting, grouping, labels and state marks live in the
   screen's `model.ts`: typed state in, typed view model out. It has no DOM and no React,
   so a Node test can call it.
4. **Components only draw.** They take the view model as props and sit in the atomic
   levels; `console/scripts/check-levels.mjs` checks the imports.
5. **Actions are commands.** Each write is one entry in the screen part's command table
   (`ctx.commands`), so the bus, the catalog and taps see it, and the page calls a typed
   function.
6. **A screen is added by registering it.** The shell lists what the `console.screen`
   seam holds (`screens/part.tsx` registers the built-in pages). A panel, a timeline row kind, a settings widget and an AI permission-card
   kind each have a seam of their own. Core files have no `switch` to edit.
7. **A stateful screen keeps its state out of the components.** Settings holds one draft
   across many rows, so a controller (`screens/settings/controller.ts`) owns it and pure
   functions (`view.ts`) say what each part of the page shows. The controller holds no page
   element.
8. **Strict TypeScript.** `strict` is on. New code has no `any` and no unchecked cast:
   `unknown` goes through a decoder at every boundary (stream, `api/` answers, storage,
   the address).
9. **Text that others wrote goes through one rule.** A title, a commit subject, a note or a
   name is drawn by `Untrusted` (`atoms/Marked.tsx`) or a `Fact` with `untrusted`. Both use
   `visible` in `text/untrusted.ts`: the text stays text, and a character that hides,
   reorders or disguises it is drawn as a mark that names it.

## Patterns, where the code uses them

In use today:

| Pattern | Where | Why |
| --- | --- | --- |
| Microkernel with Plug-in registration | `sdk/core/kernel.ts` `definePart`, `createSdk` | A screen is a part: started in dependency order, stopped alone |
| Publish-Subscribe Channel, Observer | `sdk/core/bus.ts`; `sdk/core/state.ts` `createStore`, `useStore` | Parts hear events without knowing each other; components redraw on store changes |
| Message Filter | `host.ts` stream topics; `sdk/core/topic.ts` `matches` | A stream asks only for the topics its screens draw |
| Messaging Gateway, Facade | `host.ts` `request`, `resync`, `connect` | One door to the daemon: session, renewal, headers |
| Message Translator, Canonical Data Model | `contracts/wire.gen.ts`, `contracts/states.ts`; `host.ts` wire event to bus event | Free JSON becomes one typed model that every screen shares |
| Durable Subscriber | `events/stream.ts` cursor and `Last-Event-ID` | A reconnect resumes where the stream stopped |
| Command, Command Message | `sdk/core/commands.ts` `command`, `bindCommands`; `screens/harnesses/part.ts` `probe`, `check`; `screens/ai/part.tsx` `cancel`, `respond`; `screens/settings/part.tsx` `review`, `save`, `undo`, `discard`; `screens/settings/controller.ts` `DraftEdit` | One definition gives the handler, the catalog entry and a typed caller. A Settings edit is a command object too: the draft holds them, and the daemon applies them together on save |
| Request-Reply | `sdk/core/bus.ts` `request`, `handle` | A command returns its outcome to the caller |
| Request-Reply with a Correlation Identifier | `screens/settings/controller.ts` `runPreview`, `loadCatalog`; `screens/ai/draft.ts` `prepare`, `send` | Each check of the draft carries a sequence number; an answer to an older draft is dropped. A request for an AI draft does the same: an answer that arrives after the reader closed the request is dropped |
| State | `screens/ai/cancel.ts` `CancelFlow` (steps: none, confirm, sending, sent, late, failed) | One cancel request moves through fixed steps; the compare view and the delegated-sessions view use it |
| State | `screens/ai/draft.ts` `DraftController` (steps: none, compose, preparing, confirm, sending) | A request for an AI draft moves through fixed steps. Send exists only in confirm, and answers only where its button has stood still |
| Memento, Command with undo | `sdk/config/part.ts` draft `undo`, `redo` | Flow editor changes can be taken back |
| Memento | `screens/flow/unstaged.ts` `unstaged`; `organisms/ConfigField.tsx` `JsonControl`, `RealTextControl` | Text typed into a file's field and not staged yet is kept per worktree and given back after a reload |
| State | `host.ts` `Phase`; `events/stream.ts` `setStatus`; `screens/settings/controller.ts` `Phase` | The connection moves between named states with fixed rules. A Settings save moves through idle, asking, confirm and saving, and a changed draft drops the token it held |
| Adapter | `sdk/config/real.ts` | The flow editor reads repository files through the same interface as examples |
| Composite | atomic levels in `console/src/**/{atoms,molecules,organisms,templates,pages}` | Larger components are made of smaller ones, with checked imports |
| Mediator | `console/part.ts` diagram events to configuration | The diagram reports; the console part decides what it means |
| Extension seam (contribution registry) | `sdk/core/catalog.ts` `contribute`; `console.screen`, `console.panel`, `console.overview.panel`, `console.settings.widget`, `console.ai.view`, `console.ai.ask`, diagram lens seams | Items are added by registering them; the rail and the page area draw the pages `console.screen` holds, the Overview draws the panels its seam holds, in their order, Settings draws a field with the control its seam holds for the field's kind, and a permission card of an AI session draws the body its seam holds for the kind of request |
| Idempotent Receiver | `navigation/tabs.ts` `once`, `receive` | A snapshot may repeat a navigation; the tab acts on each navigation ID once |
| Chain of Responsibility | `navigation/guard.ts` `addNavigationGuard`, `navigationBlock` | Each registered guard may refuse a navigation; the first reason is reported. Settings registers its own |
| Strategy | `screens/ai/part.tsx` `aiAskSeam`, `askBody`; `molecules/ai/AskBody.tsx` `ResolvedBody`, `OwnToolBody` | One body per kind of request, all with the same properties (`AskBodyProps`). The card asks for the body of its request's kind and keeps the heading, the clock and the two buttons itself |
| Observer | `screens/observed.ts` `Observed`; `molecules/useObserved.ts`; `screens/ai/sessions.ts` `SessionsController` and the other controllers in `screens/ai/` | A controller without DOM holds what a view shows and counts its changes; the component draws again on each one |
| Strategy and Factory Method | `screens/settings/part.tsx` `widgetFor`, `BUILT_IN`; `molecules/settings/controls.tsx`, `TableControl.tsx` | One control per widget kind, all with the same properties (`WidgetProps`). The page asks for the control of a field and never names a kind; a table cell is made the same way |
| Observer with a Presentation Model | `screens/settings/controller.ts` `subscribe`, `render`; `screens/settings/view.ts`; `organisms/settings/use.tsx` `useController` | The controller holds the draft and tells the page when it changed; pure functions turn it into what each part of the page says |
| Mediator | `screens/settings/controller.ts` `attach`, `jump` | A row says how to focus its control; the switch panel asks for a setting by key and does not know its row |
| Strategy by table | `screens/overview/timeline-model.ts` `STATE_VIEWS`, `LINK_NAMES`; `panels-model.ts` `CI_LABELS`; `screens/plugins/model.ts` `STATE_VIEWS`, `DETAILS`, `TIER_VIEWS`; `screens/harnesses/model.ts` `KIND_VIEWS`, `STATE_NAMES` | One entry per operation state, link kind and check result says how it is drawn; no `switch` in a component |
| Command Message between parts | `screens/overview/part.tsx` `showApproval` | The timeline asks for an approval to be shown; the Approvals panel answers, and neither imports the other |

## Order of work

Contracts and decoders, then Overview panels, Plugins, Harnesses, tab navigation, Settings
and AI sessions. Each ported controller in `console/src/console/live/` was deleted when its
React replacement passed the same browser tests; none is left. The checklist's "How the screens are
built" note says which screens are converted.
