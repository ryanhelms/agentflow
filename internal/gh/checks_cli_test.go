//go:build darwin || linux

package gh

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// endlessCLI is a gh that prints head (printf escapes allowed) and then
// unit for ever, until agentflow ends it.
func endlessCLI(t *testing.T, head, unit string) *Client {
	t.Helper()
	dir := t.TempDir()
	command := filepath.Join(dir, "gh")
	const script = `#!/bin/sh
printf "$AGENTFLOW_GH_HEAD"
while :; do printf '%s' "$AGENTFLOW_GH_UNIT$AGENTFLOW_GH_UNIT$AGENTFLOW_GH_UNIT$AGENTFLOW_GH_UNIT" || exit 0; done
`
	if err := os.WriteFile(command, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("AGENTFLOW_GH_HEAD", head)
	t.Setenv("AGENTFLOW_GH_UNIT", unit)
	return NewCLI(command, dir, "github.com")
}

// ciBoundedCLI is the CLI half of TestCIBoundedReads: an endless gh body
// is cut at MaxJSON, and the CLI backend reads no job log.
func ciBoundedCLI(t *testing.T) {
	// 16 KiB items: the 1 MiB cap stops the list before 100 of them.
	c := endlessCLI(t, `HTTP/2.0 200 OK\r\nContent-Type: application/json\r\n\r\n{"check_runs":[`,
		fmt.Sprintf(`{"id":1,"name":"lint","head_sha":"%s","conclusion":"failure","output":{"text":"%s"}},`, ciSHA, strings.Repeat("x", 16<<10)))
	// gh is ended at the cap, not when the 20 s request timeout runs out.
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	start := time.Now()
	checks, truncated, err := c.FailedChecks(ctx, "o/r", ciSHA)
	if err != nil || !truncated || len(checks) == 0 || len(checks) >= (1<<20)/(16<<10) {
		t.Fatalf("checks %d, truncated %v, err %v", len(checks), truncated, err)
	}
	if took := time.Since(start); took > 3*time.Second {
		t.Fatalf("gh was not ended at the cap: %s", took)
	}
	if _, err := c.JobLogTail(t.Context(), "o/r", ciSHA, ciCheck(), 32<<10); !errors.Is(err, ErrLogUnsupported) {
		t.Fatalf("err = %v", err)
	}
}
