# Flaky tests

Real flakes, with the evidence. A test that fails once is recorded here, not retried away.

## TestNextTimelineBrowser: "a copied operation ID was not announced"

- **Seen:** 2026-12-06, CI run 47703300370 (PR #332), job `go-console (3/4)`, `go test -race`
  with the runner's Chrome, in a shard with about 55 other `internal/webui` tests.
- **Failure:** `next_browser_test.go:138: Chromium regression checks failed: Error: a copied
  operation ID was not announced:` followed by an empty string, from
  `internal/webui/testdata/next/timeline-test.js:243`. The page's `#live-announcer` was still
  empty 8 s after Copy ID was clicked.
- **Not reproduced:** 15 of 15 passes locally with `-race -count=15` and the headless shell
  (about 4 s each). The same test passed in the earlier unsharded CI run of PR #331.
- **Suspects:** `console/src/console/live/announce.ts` (the announcement is dropped when
  `#live-announcer` is not in the page at that moment, or never delivered when its frame and
  timer both starve), on a loaded runner.
- **Status:** open. Not fixed and not retried. A second failure should add its run link here.
