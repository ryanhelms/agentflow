# The Settings page

The Settings page (`#settings`) edits every option of the two `config.yml` layers with a
structured control. Edits collect in one draft, are checked as you make them, and are saved
together after a review. The contract is in the
[ADR](../../knowledge/engineering/decisions/event-driven-platform.md), section "Phase 4".
The page follows [live stream patterns](live-stream.md) for everything it shows from the
stream.

| File | Holds |
| --- | --- |
| `console/src/console/screens/settings/part.tsx` | the widget registry: one control per `FieldMeta.widget`, and the page's commands |
| `console/src/console/molecules/settings/` | the controls |
| `console/src/console/screens/settings/controller.ts`, `model.ts`, `view.ts` | the page's logic: draft, live checks, conflicts, review, undo, filters |
| `console/src/console/organisms/SettingsPage.tsx`, `console/src/console/organisms/settings/` | `#page-settings`, the field rows, the Save bar and the review dialog `#settings-review` |
| `console/src/console/classic.css` | every rule of the page (`st-`), tokens only |

## Requests and the stream

| What | How |
| --- | --- |
| Current values, revisions, problems, the last save, the branch | the worktree's `settings` state on the event stream (`SettingsState`) |
| The field catalog | `GET api/settings/catalog`, once when the page first opens and again when `catalog_revision` changes |
| Live checks | `POST api/settings/preview` with the draft's `ChangeSet`, 250 ms after the last edit |
| Save | `POST api/settings/save`, first without and then with `approval` |
| Undo, Redo | `POST api/settings/undo`, first without and then with `approval` |

Nothing polls. A new state while a draft is open starts one more check, because the
revisions the draft is based on changed.

## Controls

`widgetFor(field)` in `screens/settings/part.tsx` picks the control for a catalog field
(Factory Method) from the `console.settings.widget` seam. Every control is a component with
the same properties (`WidgetProps` in `screens/settings/model.ts`): the field, its `value`,
the inherited value, `disabled`, and the IDs of its label and description. It reports each
edit through `onChange` as `{value}`, `{inherit: true}` or `{incomplete: "why"}`.

| Widget | Control |
| --- | --- |
| `toggle` | a switch (`role="switch"`) |
| `select`, `provider-picker` | a native select with the schema's `enum`; the first choice is "Inherit" |
| `stepper` | a number with − and + and the field's `min`, `max` and `step` |
| `duration` | an amount and a unit, saved as a Go duration (`5m`); checks `min_duration` and `max_duration` |
| `chips` | a list of entries with a remove button each; an `enum` becomes a select, an integer list takes numbers |
| `kv-table` | a table with a key column and one cell per value or column; column keys are property paths (`native.channel_id`); more than three columns stack into labelled cells |
| `list` | a table with one row per item, with move up, move down and remove |
| `branch-picker` | a text input that offers the checkout's branches, or chips when `picker.multiple` |
| `file-picker` | a path input that offers the registered files matching `picker.glob`; a repository path may not leave the repository |
| `credential-ref` | the name of an environment variable; anything that is not a variable name is refused, so a pasted secret never becomes an edit |
| `text` | a text input with the schema's suggestions |

Rules:

- A field with a structured kind never gets a free-text editor. A value no control can edit
  (a map of free objects) is shown read-only with a pointer to the Files page.
- Add a widget kind by contributing it to the `console.settings.widget` seam
  (`settingsWidgetSeam`). A field without metadata takes the first control that suits its
  schema (`derive`).
- A cell of a table is built by the same registry, so a map of lists holds chips and a map
  of maps holds a nested table.
- An inherited value shows as a placeholder in a typed control, as "Inherit (value)" in a
  select, and as the value itself in a switch, chips or a table.

## A field row

Left: the label (`<label for>`), the description, the layer tag (Personal or Repository,
with the provider), when a change applies, and the field ID in mono. Right: the control,
then:

1. **Source**: "Set in the repository file.", "Not set here. Uses the default: confirm.",
   or "Set in the repository file, but no selected provider uses it." for a stored value
   nothing reads. Such a row offers **Remove** in place of **Inherit**.
2. **Ceiling**: when `capped_by` is set, the ceiling's label and the effective value, with
   an amber keyline.
3. **State**: the tag "Edited · Saves as a draft pull request" (where the change will go),
   **Revert** (drop the edit) and **Inherit** (an `unset` edit).
4. **Conflict**: "Changed outside this page: it is now X. Your edit sets Y." with
   **Keep my edit** and **Use the new value**.
5. **Diagnostics** of the last check: a filled square for an error, a hollow diamond for a
   warning, a hollow circle for a note. The control gets `aria-invalid` on an error.

The row's left keyline shows its state: blue for edited, amber for a conflict, red for an
error. A table control takes the full row width.

Only the settings the selected providers read show; there is no "show all". The Atlassian
e-mail, the Jira and Confluence keys, the flow map and the task templates follow the same
rule. A stored value nothing reads still shows, so it is never invisible. A provider
picker always shows, so a switch is always possible, and a group nothing applies in is not
listed. Advanced fields are hidden until **Show advanced** is ticked, a search finds
them, or they are set.

## Switching a provider

Choosing another provider in the draft shows that provider's settings at once, and a
panel under the picker says what the switch does:

- **NEW needs**: the required settings still empty, each a link to its control. The
  control is tagged **Required** and its message names it by its label;
- **Saving removes**: the stored settings the new provider does not use, with their values,
  under a warning mark, then "From the repository file, .agentflow/config.yml. Personal
  settings stay.";
- **Kept**: the stored settings it also accepts, with their values.

The panel is part of the picker's description, and the switch is announced with the check
result in one message: what is removed and what is needed. The panel makes no Undo
promise, because that depends on the save mode.

The old provider's settings leave the page. Changing the selection by any control
(**Revert**, **Inherit** or another choice) drops the unsaved values that only the
abandoned provider read, and says which under the picker. A drafted **Remove** stays.
If the selection changes outside the page, an unsaved value nothing reads keeps a warning
on its row. While a required setting is empty the Save bar says so and **Review and save**
is disabled. The review lists the removals apart, under "Removed with this save". They
need no tick: confirming the save is the consent.

A search that only hidden settings match says how many matches belong to providers that
are not selected, and links the pickers.

## The Save bar

The bar sticks to the bottom of the window. It appears with the first edit and stays
until the draft is saved or discarded.

- "3 unsaved changes", "removes 4 stored settings" when a switch removes some, then the check result ("Checking…", "1 conflict · 1 error ·
  2 warnings", "No problems found"), then where the changes go ("2 to your personal file ·
  1 to a draft pull request").
- **Discard** asks once, clears the draft and moves focus to the page title.
- **Review and save** opens the review.
- The second row is the last save, from `last_save` on the stream: who saved how many
  settings and when (removals counted apart), the publication link, and **Undo**, or
  **Redo** when the record is itself an undo. When the save cannot be undone the row says
  why.

## The review

A modal dialog. It shows, from the last preview:

- each change with its label, ID, destination, value before and after, effective value
  and when it applies;
- a tick for every entry of `confirm`. A loosening change has an amber ground and the tag
  "Loosens policy". **Save** stays disabled until every tick is set;
- the removals in their own list, and above the buttons how many there are, that they
  leave the repository file while personal settings stay, and what Undo can do in the
  chosen mode: in a worktree it restores them until the next save; with a pull request it
  cannot until the change is merged and in this worktree. The button counts them too
  ("Save 2 changes, remove 4");
- other settings whose effective value changes (`effects`);
- for repository changes: the mode (draft pull request by default, this worktree, or the
  default branch), the title and task reference, the destination, and the diff of
  `.agentflow/config.yml`. The worktree choice is disabled on a protected branch;
- a note that personal settings go to `~/.agentflow/config.yml`. Personal YAML is never
  shown.

**Save** sends the change set without `approval`. The console answers with a request to
confirm; the dialog shows its reason and the button becomes **Confirm and save**, which
sends the same change set with the token. Any change to the draft, the mode or the title
drops the token. A refusal comes back as a preview and its diagnostics show in the dialog.
Undo uses the same dialog: it shows what the undo puts back and asks for **Confirm and
undo**. When some settings changed since the save, **Undo the other settings** retries
with `skip_conflicts`. When the restored provider cannot use a value that would be left
behind, nothing is undone, the dialog says why and that button goes. Closing the Undo
dialog returns the focus to **Undo**.

## Outside edits

When a new state arrives, each edit's `expect` is compared with the field's layer value:

- unchanged: nothing happens;
- the layer now holds what the edit wants: the edit is dropped;
- anything else: the row shows the conflict. **Keep my edit** sets `expect` to the new
  value; **Use the new value** drops the edit.

A field that is not in the draft updates in place with the `live-changed` highlight and
one announcement ("Subject length changed to 80.").

## Search, filters and groups

- Search matches every word against the label, the description, the ID and the provider.
- **Modified only** shows the fields in the draft or set in a layer file.
- The group list comes from the catalog. A group is an address: `#providers`,
  `#providers?role=task_management`, `#autonomy`, and `#settings?group=<id>` for the
  others. The rail's **Providers** and **Autonomy** entries are these addresses, so
  `agentflow ui --screen providers` and old links open the Settings page.

## The draft in the browser

The draft is stored per worktree in `localStorage` under `agentflow.settings:<path>`:
the edits with their `expect`, and the repository mode, title and task reference. It
survives a reload and a session change. A sensitive value is never stored. A draft cannot
authorize a write: every save needs a fresh confirmation.

## Accessibility

- Every control is named by its visible label; its description, source and diagnostics
  are its `aria-describedby`. Table cells are named "column, row".
- Everything works from the keyboard with native controls; focus is always visible.
  Removing a chip or a row moves focus to its neighbour.
- Changes are announced through `#live-announcer`: the first edit, each check result that
  differs from the last, conflicts, outside edits, filter results and saves.
- State never depends on colour alone: the tag text, the diagnostic mark's shape and the
  sentence carry it. Reduced motion and forced colours are handled as in `live-stream.md`.

## Tests and the fixture

`go test ./internal/webui -run TestNextSettings` runs the Settings checks in a browser (set
`AGENTFLOW_TEST_CHROME`). `TestNextSettingsFullBrowser` runs
`testdata/next/screens-settings-full.js` against a scripted stream and fake endpoints.
`testdata/settings/catalog.json` is `config.Catalog()` and `config.Groups()` as JSON;
regenerate it when the catalog changes (`TestSettingsFixtureUsesMatchTheCatalog` fails when
its provider uses drift).

`testdata/settings/demo.js` answers the requests in the page for the review matrix
(`TestNextUIReviewBrowser`), which audits the Settings, Providers and Autonomy groups and
the open review.
