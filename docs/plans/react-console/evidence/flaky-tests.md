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
