# The React console's look, compared with the original console

Open [index.html](index.html) to see the original console, the React console before this
work and the React console after it, side by side.

## What changed

- The pages that came from the original console (Overview, Settings, Plugins, Harnesses,
  AI sessions) now carry the original's own style rules (`console/src/console/classic.css`).
- The shell keeps the React layout (icon rail, inspector, dock, status bar). Its type,
  colours and controls take the original's values: text 14/21, the midnight rail with a
  3 pixel green mark, a 56 pixel top bar, flat buttons at weight 620.
- Every screen scrolls by mouse and keyboard.

## How it was measured

Both consoles were filled with the same example data. A script read the computed style of
every text element in both and compared them by element. Before the work, 686 kinds of
difference; after the page rules, 56, most of them in the shell; the shell work removed the
ones that have an equivalent element in the original.

## Differences that remain, and why

| Difference | Reason |
| --- | --- |
| The rail shows icons only, without page names | The React layout was kept by decision |
| Inspector, dock and status bar have no counterpart in the original | The React layout was kept |
| Provider roles is a table drawn as rows | A table reads better in a screen reader |
| `--bad` and `--bad-bg` are overridden in the console | The token package has other values than the original |
| One setting chip uses the mono face (the design lint reports it once) | It is the original's value |

## Tests that pin it

- `TestNextLookBrowser` (`internal/webui/testdata/next/look-test.js`): sizes, weights and colours.
- `TestNextScrollBrowser` (`internal/webui/testdata/next/scroll-test.js`): every screen scrolls.

## How the pictures were made

`AGENTFLOW_TEST_SCREENSHOTS=<folder> go test ./internal/webui -run 'TestUIReviewBrowser|TestNextUIReviewBrowser'`
writes the pictures; `cwebp -q 72 -resize 1200 0` made them small.
