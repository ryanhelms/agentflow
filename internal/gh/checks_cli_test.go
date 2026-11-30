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
}

// logCLI is a gh that maps check run 77 to job 555 through gh api, as the
// REST backend does, and prints LOG for gh run view, recording its
// arguments. With AGENTFLOW_GH_ENDLESS=1 the log never ends.
func logCLI(t *testing.T, log string) (*Client, string) {
	t.Helper()
	dir := t.TempDir()
	command := filepath.Join(dir, "gh")
	script := `#!/bin/sh
test -z "${GH_TOKEN+x}${GITHUB_TOKEN+x}${GH_HOST+x}${GH_REPO+x}" || exit 9
if [ "$1" = run ]; then
	printf '%s\n' "$@" > run-args
	if [ "${AGENTFLOW_GH_ENDLESS:-0}" = 1 ]; then
		while :; do printf 'line of log\n' || exit 0; done
	fi
	printf '%s' "$AGENTFLOW_GH_LOG"
	if [ "${AGENTFLOW_GH_LINGER:-0}" = 1 ]; then
		/bin/sleep 8 &
	fi
	exit "${AGENTFLOW_GH_RUN_EXIT:-0}"
fi
for last; do :; done
case "$last" in
repos/o/r/actions/runs\?*)
	printf 'HTTP/2.0 200 OK\r\n\r\n{"workflow_runs":[{"id":11,"head_sha":"` + ciSHA + `","check_suite_id":9}]}' ;;
repos/o/r/actions/runs/11/jobs\?*)
	printf 'HTTP/2.0 200 OK\r\n\r\n{"jobs":[{"id":555,"run_id":11,"head_sha":"` + ciSHA + `","check_run_url":"https://api.github.com/repos/o/r/check-runs/77"}]}' ;;
*)
	printf 'HTTP/2.0 404 Not Found\r\n\r\n{}'; exit 1 ;;
esac
`
	if err := os.WriteFile(command, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("AGENTFLOW_GH_LOG", log)
	t.Setenv("AGENTFLOW_GH_ENDLESS", "0")
	t.Setenv("AGENTFLOW_GH_RUN_EXIT", "0")
	t.Setenv("AGENTFLOW_GH_LINGER", "0")
	return NewCLI(command, dir, "github.com"), dir
}

// On a workstation, with gh's login, a job log comes from gh's documented
// command: the job agentflow matched, --log-failed, the repository named
// in full; the tail is kept and an endless log is dropped.
func TestJobLogTailThroughTheCLI(t *testing.T) {
	var full strings.Builder
	for i := range 3000 {
		fmt.Fprintf(&full, "test\tRun tests\tline %d\n", i)
	}
	c, dir := logCLI(t, full.String())
	tail, err := c.JobLogTail(t.Context(), "o/r", ciSHA, ciCheck(), 1024)
	if err != nil {
		t.Fatal(err)
	}
	if !tail.Cut || len(tail.Text) > 1024 || !strings.HasSuffix(tail.Text, "line 2999\n") || !strings.HasPrefix(tail.Text, "test\t") {
		t.Fatalf("tail = %v %q", tail.Cut, tail.Text)
	}
	args, err := os.ReadFile(filepath.Join(dir, "run-args"))
	if err != nil || string(args) != "run\nview\n--job\n555\n--log-failed\n--repo\ngithub.com/o/r\n" {
		t.Fatalf("gh run view args = %q %v", args, err)
	}

	t.Setenv("AGENTFLOW_GH_RUN_EXIT", "1")
	if _, err := c.JobLogTail(t.Context(), "o/r", ciSHA, ciCheck(), 1024); !errors.Is(err, ErrLogUnavailable) {
		t.Fatalf("a failing gh: %v", err)
	}
	t.Setenv("AGENTFLOW_GH_RUN_EXIT", "0")
	t.Setenv("AGENTFLOW_GH_ENDLESS", "1")
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	if _, err := c.JobLogTail(ctx, "o/r", ciSHA, ciCheck(), 1024); !errors.Is(err, ErrLogUnavailable) {
		t.Fatalf("an endless log: %v", err)
	}
	for _, repo := range []string{"-o/r", "o/r --x", "o"} {
		if _, err := c.cli.jobLog(t.Context(), repo, 555, 1024); !errors.Is(err, ErrLogUnavailable) {
			t.Errorf("repo %q: %v", repo, err)
		}
	}
}

// A child of gh that keeps gh's output open does not hold agentflow past
// the deadline: Wait ends after WaitDelay, and the log is not used.
func TestJobLogTailDoesNotWaitForAChildOfGh(t *testing.T) {
	c, _ := logCLI(t, "line\n")
	t.Setenv("AGENTFLOW_GH_LINGER", "1")
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	start := time.Now()
	_, err := c.JobLogTail(ctx, "o/r", ciSHA, ciCheck(), 1024)
	if took := time.Since(start); took > 6*time.Second {
		t.Fatalf("waited %s for a child of gh", took)
	}
	if !errors.Is(err, ErrLogUnavailable) {
		t.Fatalf("err = %v", err)
	}
}
