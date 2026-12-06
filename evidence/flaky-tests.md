# Flaky tests

Real flakes, with the evidence. A test that fails once is recorded here, not retried away.

## TestNextTimelineBrowser: "a copied operation ID was not announced"

- **Seen:** 2026-12-06, CI run 47703300370 (PR #332), job `go-console (3/4)`, `go test -race`
  with the runner's Chrome, in a shard with about 55 other `internal/webui` tests.
- **Failure:** `next_browser_test.go:138: Chromium regression checks failed: Error: a copied
  operation ID was not announced:` followed by an empty string, from
  `internal/webui/testdata/next/timeline-test.js:243`. The page's `#live-announcer` was still
  empty 8 s after Copy ID was clicked.
- **Not reproduced by load:** 15 of 15 passes locally with `-race -count=15`, and 8 of 8 with
  40 busy loops running beside it. The same test passed in the earlier unsharded run of PR #331.
- **Root cause (test, not product):** the empty string in the message was misleading. The
  message was built with `said()` when `until(...)` was called, before the click, so it showed
  the announcer as it was then, not at the 8 s timeout. The announcer was not empty at the end.
  The step before (the delta that adds the document operation `op-doc`) makes the Timeline
  announce "Command line: Create a local commit applied: feat: op-doc." in
  `Timeline.tsx`; `announce.ts` delivers it with the next frame or, at the latest, after 250 ms.
  The test saw the row, clicked Copy ID within a few milliseconds, and `copyID`'s
  "Operation ID copied." reached `announce()` while that arrival was still pending. Messages of
  one update are joined by design (`pending.join(' ')`), so the region read
  "...feat: op-doc. Operation ID copied." and `said() === "Operation ID copied."` could never
  hold. On a quick machine the frame fires first; a runner that draws its frame late loses
  the race. No announcement is lost and a screen reader hears both sentences, so the product
  is right.
- **Reproduced on demand:** with `requestAnimationFrame` made a no-op before that delta, the
  old test failed every time with `"Command line: Create a local commit applied: feat: op-doc.
  Operation ID copied."`.
- **Fix:** `timeline-test.js` now waits until the arrival has been announced before it clicks
  Copy ID, and the test starves the frame on purpose around that wait (restoring it after), so
  the timing that failed on CI is the same on every run. The strict equality
  `said() === "Operation ID copied."` is unchanged. The two Copy ID messages are now built when
  the wait times out (`until` takes a function), so a failure shows the text at that time.
- **Status:** fixed. Passes 3 of 3 with the starved frame; the old check fails it every time.

## TestConfigEdits/poll: "no-op rewrite reported"

- **Seen:** 2026-12-06, CI run 47710483653 (PR #334, which does not touch `internal/watch`),
  job `go-packages (8/8)`: `watcher_test.go:394: no-op rewrite reported:
  {layer:repo paths:[.agentflow/config.yml]}`, poll mode only.
- **Root cause (test, not watcher):** the test wrote with `os.WriteFile`, which truncates the file
  and then writes it. The polling source scans every 50 ms; a scan that lands between the
  truncate and the write (a loaded runner) reads an empty file, and the config translator,
  which compares content hashes, correctly reports that change. The same happens for the
  earlier "config edited" write, whose second half then arrives as a straggler inside the 700 ms
  quiet window. The watcher is right to report what it sees; it hashes content, so a rewrite
  that is seen whole is never reported.
- **Reproduced on demand:** a probe that truncated the file, waited 200 ms and then wrote the
  same content failed with exactly this message (probe removed).
- **Fix:** both writes of the test now go through `replaceFile` (a temporary file renamed over
  the target, as an editor that saves safely does), so no scan can see the file empty. The
  assertion, no `ConfigLayerChanged` for a rewrite of the same content, is unchanged. The
  truncate-then-write case is still reported, as before.
- **Status:** fixed; 5 of 5 passes.

## TestRebaseStartAndAbort/notify: "no back on topic"

- **Seen:** 2026-12-06, CI run 47711264710 (PR #335), job `go-packages (3/12)`:
  `watcher_test.go:317: no back on topic`, after the 5 s wait (6 s with the shard's load). The
  earlier `internal/watch` flake is TestConfigEdits/poll, run 47710483653 (above).
- **Root cause (test, not watcher):** the watcher reports differences between two looks at the
  state, never every write. The test aborted the rebase as soon as the operation event
  ("rebase started") arrived. HEAD is detached at that point, but its change can be in a later
  batch than the operation's. When the abort put HEAD back on `topic` before that batch ran,
  the watcher saw HEAD unchanged (`topic` before, `topic` now) and rightly reported nothing, so
  "back on topic" never came.
- **Reproduced on demand:** a probe that ran `git rebase` and `git rebase --abort` back to back
  before the watcher ran produced no operation and no HEAD event at all (probe removed). Not
  reproduced by load alone: 40 runs with `-race -cpu 1` and 12 busy loops passed.
- **Fix:** the test now waits for the "HEAD detached by the rebase" event (the rebase has
  stopped, so that state is stable and must be reported) before it aborts. The assertions are
  unchanged and one is added. The other tests in the package wait for each step's event before
  the next change, so they do not share this pattern.
- **Status:** fixed; 10 of 10 passes.

## Assistant tests: "TempDir RemoveAll cleanup: directory not empty"

- **Seen:** 2026-12-06, CI run 47711871857 (PR #335), job `go-console (3/8)`:
  `TestAssistantRunsInThePrimaryCheckoutOnDevelop`, `testing.go:1464: TempDir RemoveAll cleanup:
  unlinkat /tmp/TestAssistantRunsInThePrimaryCheckoutOnDevelop.../005: directory not empty`.
  The same class as the earlier `TestAssistantHeartbeat` failure.
- **Root cause:** a chat's drive goroutine and its session host outlive the HTTP request on
  purpose (the session outlives the page), and nothing waited for them. A test that returned
  with a run still open (an approval waiting, a turn finishing) left the host writing its
  heartbeat and records into the rig's session home while `t.TempDir` removed it. The drive
  also ran on `context.Background()`, so no one could end it.
- **Fix, at the rig and the daemon:** the console's chats now run under a context of the server,
  and every chat goroutine (drive, session host, idle poller) is counted. `server.drainAssistant`
  cancels that context (a waiting confirmation is declined, a session is cancelled) and waits,
  with a timeout that fails loudly, until all of them returned. The daemon calls it for every
  console when it stops with a live session, and `NewAssistantConsoleForTest` registers it as a
  cleanup after the test's directories exist, so it runs before they are removed. The workaround
  in `TestAssistantHeartbeat` (declining the run in a `defer`) is gone; its assertion is
  unchanged. Every Assistant test goes through this rig.
- **Status:** fixed; the Assistant tests pass 30 of 30 with `-race -count=30`. The failure was
  not reproduced before the fix, so there is no before number.
