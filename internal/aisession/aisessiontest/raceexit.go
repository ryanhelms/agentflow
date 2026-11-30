package aisessiontest

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

// A fake harness is this test binary. Built with -race it sleeps 1 s when
// it exits with status 0 (GORACE atexit_sleep_ms, default 1000), and the
// session ends only once the harness has exited, so every session test
// waited that second. The session environment drops GORACE, so the /bin/sh
// wrappers set it after that, unless it is already set. With 0 the race
// runtime still reports a race and still exits 66; it only stops waiting
// for other threads first.
const (
	raceExitValue = "atexit_sleep_ms=0"
	goraceSet     = "gorace-set"
)

// QuickExit replaces the /bin/sh fake harness at path (such as one
// acptest.Install wrote) with a wrapper that sets GORACE as Install's
// wrapper does and runs the original, moved to a fresh temporary
// directory. The harness then sees GORACE in its environment.
func QuickExit(tb testing.TB, path string) {
	tb.Helper()
	skipWindows(tb)
	inner := filepath.Join(tb.TempDir(), filepath.Base(path))
	if err := os.Rename(path, inner); err != nil {
		tb.Fatal(err)
	}
	body := fmt.Sprintf("#!/bin/sh\nif [ -z \"${GORACE+x}\" ]; then GORACE=%s; export GORACE; fi\nexec %s \"$@\"\n", shq(raceExitValue), shq(inner))
	if err := os.WriteFile(path, []byte(body), 0o755); err != nil {
		tb.Fatal(err)
	}
	if err := os.Chmod(path, 0o755); err != nil { //nolint:gosec // a fake harness must be executable
		tb.Fatal(err)
	}
}
