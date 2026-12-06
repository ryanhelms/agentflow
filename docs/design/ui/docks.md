# Docks

The console has two docks on the stage: the **side panel** on the right edge (Inspector and
Assistant) and the **bottom panel** on the bottom edge (Changes, YAML, Checks, Events,
History, CLI and every panel a plugin adds through the `console.panel` seam). This note
audits how they behaved before the edge strips and records the design that replaced it.

Code: `console/src/console/organisms/Dock.tsx` (frames, strips, resizer),
`console/src/console/part.ts` (dock state, commands, layouts, persistence),
`console/src/console/pages/ConsolePage.tsx` (keys), `console/src/console/console.css`
(`.dock`, `.strip`), `console/src/console/templates/ConsoleTemplate.tsx` (space).

## Audit (before the change)

Method: the demo build (`npm run build:demo`) driven by Playwright in the headless shell at
1280 x 800 (the smallest window) in dark and light, with screenshots of every state and the
DOM, ARIA, focus and store read back after each step.

### Model

Each dock had `{ open, pin, tab, size }`. `pin: false` was called "float": the dock was drawn
over the page instead of beside it. A closed dock left nothing on screen: the only ways back
were the keys `I`, `B` and `A`, the two status-bar buttons, the rail's chat button and the
command palette. Nothing was stored: `localStorage` held only saved layouts (`af.layouts`).

### Flows

| Flow | What happened |
| --- | --- |
| Open on load | Both docks pinned and open (layout **Edit**). Page 900 x 486 at 1280 x 800. |
| Pin off ("float") | The dock stayed where it was and the page grew under it: the diagram re-laid out beneath the panel. |
| Floating dock, click elsewhere | Stayed open. Only `Esc` or a click on the empty diagram closed it. |
| Close (`x`, "Collapse") | The dock slid out of the window. Its tabs went with it: no edge marker. |
| Switch tab | Click a header tab. Arrow keys did nothing. Every tab was a tab stop. |
| Resize | Drag the 5 px edge. Right 280 to 620 px, bottom 120 px to the stage height less 120 px. No keyboard, no double-click reset; the handle was `aria-hidden`. |
| `I`, `B`, `A` | Toggle the dock (`A` focuses the chat field). `I` and `B` left the focus where it was. |
| Focus mode (`.`) | Both docks hidden and inert; the page takes the whole window. `I`/`B` leave focus mode and bring both docks back. |
| Layout presets | **Edit**, **Review** (side panel closed, taller bottom), **Focus**, shared **Release day**. `openDock` and `toggleTab` did not mark the layout Custom; `toggleDock`, `pin` and `resize` did. |
| Reload | Everything back to **Edit**: pin, open, tab and size were lost. |
| AI sessions page | Both docks removed (the page needs the full width), but `I`, `B` and `A` still changed the hidden state, and the status-bar buttons still showed pressed. |

### Issues

Severity: **high** breaks the task or loses work or orientation; **medium** is wrong or
inaccessible but has a workaround; **low** is polish.

| # | Issue | Severity |
| --- | --- | --- |
| 1 | A closed or floating dock leaves no trace on its edge. The panel's tabs, counts (Checks 1) and the way back are invisible. Not the owner's target: an unpinned dock should collapse to tabs on its edge. | high |
| 2 | A floating dock never closes on an outside click or when the focus leaves; only `Esc` or a click on the empty diagram. | high |
| 3 | Unpinning shifts the layout of the page under the panel (the diagram re-lays out at 1228 px under a 328 px panel), and the hidden part of the page cannot be reached. | high |
| 4 | Dock state is not stored: a reload loses pin, open, tab and size. | high |
| 5 | A floating bottom dock spans under the pinned side panel and covers its lower half (z-order 8 over 5). | medium |
| 6 | Tabs have no `aria-controls`, the body is not a `tabpanel`, every tab is a tab stop and arrow keys do nothing. | medium |
| 7 | The resize handle is `aria-hidden`: no keyboard resize, no value for a screen reader, no double-click reset. | medium |
| 8 | Opening a dock with a key does not move the focus into it, and closing it from inside drops the focus to the page body. | medium |
| 9 | On the AI sessions page the keys and status-bar buttons change dock state nobody can see; leaving the page shows the surprise. | medium |
| 10 | The pin button's name ("Pin or float this panel") does not say what a press does; its unpressed state looks like a plain icon. "Collapse" is the name of a close button. | low |
| 11 | `openDock` and `toggleTab` leave the layout name on a preset after the docks changed. | low |
| 12 | Pin and close are not announced; a screen reader hears nothing when a dock goes. | low |
| 13 | The status-bar side-panel button shows the hint `I`, but `I` means "Inspector" and the button toggles whatever tab is open. | low |
| 14 | Many bottom tabs shrink to fit at a narrow page (549 px of tabs in 549 px at a 620 px side panel); no scroll marker. | low |
| 15 | No drag-to-dock between edges. | not a bug; out of scope |

Light and dark both draw the docks correctly; hover, active and focus-visible states come
from the shared buttons and tabs. The empty-dock case (no bottom panel) returned nothing and
reserved no space, which is right.

## Design

Like an IDE's tool-window strips.

- **Strips.** Each dock has a strip of tab buttons along its edge: 28 px wide on the right
  (labels in vertical text, read top to bottom), 28 px tall at the bottom. The strip is always
  there, pinned or not, so pinning, unpinning, opening and closing never move it. It is the
  dock's one tab list (`#rtabs`, `#btabs`); the open panel's header shows its title, its count
  and its actions. A tab shows the panel's count as the header tabs did.
- **Pinned.** A pinned open dock sits between the page and its strip and takes layout space.
  Its strip tab shows selected.
- **Unpinned.** An unpinned dock is collapsed to its strip. A strip tab opens the panel as a
  flyout over the page, anchored to the same edge, with a shadow. The page does not move. The
  flyout closes on `Esc`, on a pointer press outside it and its strip, and when the focus
  moves to another element outside. Menus, tips, dialogs and the palette (which live outside
  the dock) do not count as outside, and neither does a step on the diagram for the side
  panel: selecting a step shows it in the Inspector without the flyout closing and opening.
- **Actions in the header.** **Pin** (pressed when pinned): on a flyout it pins the panel;
  on a pinned dock it unpins it, which collapses it to the strip. **Hide** (`x`): closes the
  panel and keeps its mode, so a pinned panel comes back pinned.
- **Strip tab clicks.** A tab of a closed dock opens it on that panel (pinned or as a
  flyout, by its mode). The selected tab of an open dock closes it. Another tab switches.
- **Keys.** `I` Inspector, `B` bottom panel, `A` Assistant, as before; they open by the
  dock's mode. Opening a flyout moves the focus to the panel (the chat field for `A`),
  whatever opened it: a strip tab, a key, the rail, the status bar or the palette. Closing it
  while the focus is inside returns the focus to its strip tab.
  A selection on the diagram opens the Inspector without taking the focus, so arrow keys keep
  moving on the diagram.
- **ARIA.** Strips are `role="tablist"` with `aria-orientation` vertical (right) or
  horizontal (bottom). A tab is `aria-selected="true"` only while its panel is open; a
  collapsed dock has no selected tab. `aria-controls` names the open panel body, which is
  `role="tabpanel"` labelled by its tab. Roving tab index: one tab stop per strip, on the
  current tab. Arrow keys along the strip, `Home` and `End` move the focus; `Enter` or
  `Space` acts (manual activation, because a tab opens a panel). Pin and hide are announced in
  the console's polite live region.
- **Resize.** The 5 px inner edge is for the pointer: drag it, double-click it for the
  default size. It stays thin so it covers no scroll bar or button beside it. The keyboard
  control is a 24 px grip at the start of the panel's header, a focusable `role="separator"`
  with its value, minimum and maximum: the arrow keys (16 px, `Shift` 64 px), `Home`, `End`,
  and `Enter` for the default size. It drags and double-clicks too. Sizes are clamped to 280 to 620 px
  (side, never more than the stage less 200 px) and 120 px to the stage less 120 px (bottom),
  on load and when the window changes.
- **Space.** The bottom dock and its flyout end at the side panel or its strip; nothing
  overlaps another dock.
- **Persistence.** `localStorage` key `af.docks` keeps `{ right, bottom, layout }` with pin,
  open, tab and size. An open flyout is stored as closed: a reload never opens one. Focus mode
  is not stored, nor the name of the layout that turned it on. A stored
  tab that no longer exists falls back to the first panel. Saved layouts store the same
  shape.
- **Focus mode.** Docks and strips are hidden and inert; the page takes the whole window.
- **AI sessions page.** No docks and no strips, as before (the page needs the full width).
  `I`, `B` and `A` do nothing there, and the status-bar panel buttons and the rail's
  Assistant button are disabled.
- **Motion.** A flyout slides in from its edge in `--t-fast`; `prefers-reduced-motion`
  turns it off (the console's global rule).

## What the change fixed

Issues 1 to 13 above are fixed by the design: the strips (1),
flyouts that close on a press outside, `Esc` or a focus move (2), a page that never moves
under a flyout (3), `af.docks` (4), a bottom dock and flyout that end at the side panel (5),
the strip ARIA and keys (6), the grip (7), focus into a flyout and back to its tab (8),
no dock keys on the AI sessions page (9), constant **Pin** and **Hide** names with tips
that say what a press does (10), `openDock` and `toggleTab` marking a pinned dock's change
as Custom (11), the announcements (12) and no `I` hint on the side-panel button (13). Issue
14 is unchanged: the bottom strip scrolls sideways when its tabs do not fit, with no marker,
and the arrow keys bring the focused tab into view.

The browser tests' `docks` suite (`console/scripts/browser-tests.cjs`) covers the strips and
their ARIA, unpin, the flyout and an outside click, `I` and `Esc` with the focus, a flyout
opened from the status bar, a step selected under a flyout, pin, strip keys, the bottom
flyout's edge, the grip, focus
mode, the AI sessions page and a reload, at 1280 x 800.

## Found on the way

- The Assistant panel focuses its chat field when it mounts with nothing focused. With the
  docks stored, a reload on the Assistant tab therefore puts the focus in the chat field,
  and single-key shortcuts type into it until `Esc`. That focus rule lives in
  `console/src/console/organisms/Assistant.tsx` (owned by the Assistant work).

## Left for the owner

- Whether the AI sessions page should show the strips (28 px) so the Assistant is one click
  away there.
- Whether the status-bar panel buttons are still wanted now that the strips show the docks.
- Drag-to-dock between edges and floating windows: not built.
