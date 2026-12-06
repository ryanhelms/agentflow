# Tests that fail sometimes without this branch

Measured on 2026-12-05 on one Mac with Google Chrome. Each test ran alone, repeatedly,
with `go test ./internal/webui/ -run '^<Test>$' -count=1`. "develop" is `origin/develop`
at `402bbd5f`, in a separate worktree without any change of this branch. "branch" is
`claude/project-thread-23nzph` at `58ecd4c7`.

| Test | develop | branch | Failure text |
| --- | --- | --- | --- |
| `TestHarnessesBrowser` | 8 of 20 failed | 6 of 20 failed | `"Harness detection stopped" is folded away: Harness Claude Agent found: ready. Harness Codex CLI found: sign-in needed. Harness goose found: incompatible. and 1 more change. ...` |
| `TestEventStreamBrowser` | 2 of 12 failed | 2 of 12 failed | `the per-tab stream did not deliver a snapshot` |
| `TestNextEventStreamBrowser` | not on develop | 2 of 12 failed | `the per-tab stream did not deliver a snapshot` |

What this shows:

- `TestHarnessesBrowser` and `TestEventStreamBrowser` fail at about the same rate on
  develop as on the branch, with the same text. The branch does not cause them.
- `TestNextEventStreamBrowser` runs the same checks file as `TestEventStreamBrowser`
  against the React console's copy of the stream reader, and fails at the same step
  and rate. It has no run on develop to compare with.

The branch does not change these tests or the code of the original console they cover
(`internal/webui/static`). They are not fixed here.

## A test of this branch that failed sometimes, now fixed

`TestNextAIReport` failed 3 of 25 runs with `the request counter does not count a
request`. The original test with the same checks (`TestAIPhase10Views/report`) failed 0
of 25, so the branch caused it. The check counts requests that start after a time mark.
In the React version the probe request was sent in the same clock instant as the mark
(for example both at 504 ms), so it did not count as "after". The check now waits 5 ms
after the mark before it sends the probe. After the fix: 0 failures in 30 runs.

`TestNextHarnessesBrowser` failed 5 of 20 runs at `a24ec8a6` (before the Harnesses
conversion) and 7 of 20 after it, with `"Harness detection stopped" is folded away:
Harness Claude Agent found: ready. ...`. It is the race `TestHarnessesBrowser` has on
develop (table above). The console writes an announcement one frame after it draws the
cards. The test saw the cards, emptied the announcer and sent the next update, and the
earlier announcement then landed in the emptied announcer. The React test now waits for
that announcement before it empties the announcer. The original test is not changed.

## A timing fault that CI found, now fixed

CI failed on `3d70e295` in `TestNextTimelineBrowser` and `TestNextPluginsBrowser` with
`a requested resync highlighted or announced values`. With the page slowed ten times
(`AGENTFLOW_TEST_CPU_SLOWDOWN=10`, a new option of the browser test harness) the two tests
failed 3 of 16 runs at `3d70e295` and 7 of 24 at `a24ec8a6`, which CI had passed. The
Harnesses conversion did not cause it.

Cause: Resync makes the page forget the stream's states and asks the hub for a fresh
snapshot. The hub kept its stored states. The page then read the checkout and said hello
to the hub again, and the hub answered with the stored states. When that answer came
before the fresh snapshot, the page showed the old values and then took the fresh
snapshot as a change. The hub now sends no stored states between a requested resync and
the fresh snapshot, and the page drops stream messages queued before the hub confirmed
the resync (`console/src/console/events/stream.ts`). After the fix: 0 of 24 slowed runs
failed. The tests are not changed.

## A layout fault the AI draft test found, now fixed

`TestNextAIFullDraft` failed with `Send answered before the reader could read`: 5 of 15
runs in the working tree and 3 of 15 on a clean copy of `c338bb6f`. The original test
(`TestAIDraftBrowser`) failed 0 of 30 runs on `origin/develop` (`402bbd5f`), so this
branch caused it.

Cause: the test makes the window 360 pixels wide and back, then clicks Send at once. The
React shell chose its phone layout in a script that ran on the `resize` event, which the
browser sends later than the new width. For a moment the wide window still had the phone
layout, the Send button stood 16 pixels away from where the page had last seen it, and
the page answered "The button just moved" instead of "The button just appeared". The
original console chooses its layout in CSS media queries, which follow the window at
once. The shell's phone and tablet rules are now media queries too
(`console/src/console/console.css`). `[data-mode]` stays on `.app` for the components.
After the fix: 0 of 120 runs failed with that message. The test is not changed.

The same message came back once during the conversion of the draft view to React (1 of
about 10 runs, before the commit). Cause: the view read Send's place on every pass of
React, also one that the page around it started while the window was 360 pixels wide.
The view now reads the place only after a change of its own controller, as the original
did (`organisms/ai/DraftView.tsx`). After the fix: 0 of 30 runs failed. The test is not
changed.

## An announcement that never arrived (fixed)

`TestNextPanelsBrowser` failed once in a full run with
`the removal or the closed issue was not announced`. Alone it passed 30 of 30 runs. With
four copies of the test running at once, 1 of 160 runs failed the same way, and a record
of the announcer showed the cause: the announcer was empty and never changed in the
8 seconds the test waited. `announce` (`console/src/console/live/announce.ts`) clears the
announcer and writes the text with the next animation frame. On a starved machine the
page drew no frame, so the text never arrived. The original console's `announce`
(`app.js`) waits for a frame in the same way. The fix is in the code: a timer writes the
text after 250 ms when no frame came first. The test is not changed.

The failure `the new draft was not announced` below is probably the same cause; it has not
been seen since, and stays listed until enough runs pass.

## Seen once, cause not found

`TestNextAIFullDraft` failed 1 of 150 runs after that fix with
`the new draft was not announced` (the announcement of a draft that the page sent). The
announcer text was not recorded. It is open: it is not yet known whether the original
test fails the same way on `origin/develop`.


`TestNextHarnessesBrowser` failed 1 of 180 runs after the Harnesses conversion with
`Copy did not copy the fix command`. 160 further runs with a print of what the step saw
all passed, so the cause is not known. It is open: the next failure should record the
copied text, the announcement and the button label.

## A run where Chrome did not start

On 2026-12-05 the full `go test ./internal/webui/` run on a clean copy of `49f295b9`
failed in `TestAIPhase11Browser`, a test of the original console, with `Chromium did not
open a tab on its local debugging port within 1m30s: no debugging port yet`. Chrome
never opened a page, so no code of either console ran. The Mac's load average was 98 at
the time, from other work on it. The test passed when it ran again alone on the same
copy. `TestHarnessesBrowser` failed in the same run with the text in the table above and
also passed alone.

## The per-tab stream gave no snapshot, in two full runs

On 2026-12-05 `TestEventStreamBrowser` (the original console) failed with
`the per-tab stream did not deliver a snapshot` in a full `-race` run on a clean copy of
`f850faa4`, while a type check ran in the worktree. In a later full run on a clean copy
of `db3c185c` it failed again, and `TestNextEventStreamBrowser` failed with the same
text; both use `testdata/event-worker-test.js`. Each failed after about 8.6 s, where a
pass takes about 3 s. Both passed in an idle full `-race` run of `f850faa4`, in CI on
`f850faa4`, and 10 of 10 times when run alone. It is open: it has not yet been run on
`origin/develop`, so it is not written off. The next step is the full package on a clean
copy of `origin/develop`, several times, with the machine's load recorded.

Later on 2026-12-05 both tests ran alone on a clean copy of `origin/develop` at `6966dd2b`
(which holds this work): 20 of 20 passed each, and 20 of 20 each again with the page
slowed four times (`AGENTFLOW_TEST_CPU_SLOWDOWN=4`). The load average was 23 at the start
and 14 at the end. Three full runs after the two failures also passed. So the failure is
not reproduced: not alone, not slowed, not under that load. Both failures were in full
runs while other work used the Mac, and the original console's test failed too, so
nothing points at the React code. It stays open, not written off: the cause is not known,
and a full run under heavy load is the only place it was seen. If it shows again, record
the load and what the worker printed before the 8 s wait ended.

## After the original console was removed

The original console and its tests were deleted on 2026-12-05 (checklist rows R1 to R4).
`TestHarnessesBrowser`, `TestEventStreamBrowser` and `TestAIPhase11Browser`, named above,
no longer exist, so their failures cannot show again. Their React counterparts
(`TestNextHarnessesBrowser`, `TestNextEventStreamBrowser`, `TestNextAIPhase11`) stay, and
the open entries about them stay open. The sections above are kept as they were written.

## Two timing tests outside the console that failed once under load

On 2026-12-05 one `go test ./...` run of the removal branch failed in two packages the
branch does not change, while the console's browser tests, a build and a lint ran on the
same Mac:

- `TestStatusCLIHangsUntilKilled` (`internal/harness/harnesstest`): `calls = [], <nil>`
  after 1.00 s.
- `TestPreBashWorstLinesStayFast/session_home` (`internal/hooks`):
  `session home, many folders: took 3.280704875s`.

Both check a time limit. Run alone straight after, both packages passed
(`go test ./internal/harness/harnesstest ./internal/hooks -count=1`). They are recorded
here, not changed.
