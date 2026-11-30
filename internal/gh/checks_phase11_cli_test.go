//go:build darwin || linux

package gh

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Phase 11 B.15: on the gh command-line backend an endless annotation list
// is cut at MaxAnnotations, and gh is ended then, not at the request
// timeout.
func TestPhase11CLIEndlessAnnotations(t *testing.T) {
	c := endlessCLI(t, `HTTP/2.0 200 OK\r\nContent-Type: application/json\r\n\r\n[`,
		`{"path":"a.go","start_line":1,"end_line":1,"annotation_level":"failure","title":"t","message":"m"},`)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	start := time.Now()
	got, err := c.Annotations(ctx, "o/r", 7)
	if err != nil || len(got) != MaxAnnotations {
		t.Fatalf("%d annotations, %v", len(got), err)
	}
	if took := time.Since(start); took > 3*time.Second {
		t.Fatalf("gh was not ended at the cap: %s", took)
	}
}

// Phase 11 B.15: an endless job list is cut at its cap: the job lookup
// ends, finds no job and reads no log.
func TestPhase11CLIEndlessJobList(t *testing.T) {
	dir := t.TempDir()
	command := filepath.Join(dir, "gh")
	unit := `{"id":1,"run_id":11,"head_sha":"` + ciSHA + `","check_run_url":"https://api.github.com/repos/o/r/check-runs/1"},`
	script := `#!/bin/sh
if [ "$1" = run ]; then touch ran-log; exit 0; fi
for last; do :; done
case "$last" in
repos/o/r/actions/runs\?*)
	printf 'HTTP/2.0 200 OK\r\n\r\n{"workflow_runs":[{"id":11,"head_sha":"` + ciSHA + `","check_suite_id":9}]}' ;;
repos/o/r/actions/runs/11/jobs\?*)
	printf 'HTTP/2.0 200 OK\r\n\r\n{"jobs":['
	while :; do printf '%s' '` + strings.Repeat(unit, 4) + `' || exit 0; done ;;
*)
	printf 'HTTP/2.0 404 Not Found\r\n\r\n{}'; exit 1 ;;
esac
`
	if err := os.WriteFile(command, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	c := NewCLI(command, dir, "github.com")
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	start := time.Now()
	_, err := c.JobLogTail(ctx, "o/r", ciSHA, FailedCheck{ID: 77, App: "github-actions", SuiteID: 9}, 1024)
	if !errors.Is(err, ErrLogUnavailable) {
		t.Fatalf("err %v, want ErrLogUnavailable", err)
	}
	if took := time.Since(start); took > 3*time.Second {
		t.Fatalf("gh was not ended at the cap: %s", took)
	}
	if _, err := os.Stat(filepath.Join(dir, "ran-log")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("a log was read: %v", err)
	}
}
