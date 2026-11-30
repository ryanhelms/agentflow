package boundary

import (
	"slices"
	"strings"
	"testing"
	"time"
)

// Review of #270: forms that run a command which the first version missed.
func TestRefusesReviewForms(t *testing.T) {
	const push = "git -C /h/agentflow push"
	for _, cmd := range []string{
		"bash -c -- '" + push + "'",
		"bash -c -e '" + push + "'",
		"bash -ce '" + push + "'",
		"bash -o pipefail -c '" + push + "'",
		"fish --command='" + push + "'",
		"fish --command '" + push + "'",
		"fish -C '" + push + "' -c true",
		"env --c=/h/agentflow git push",
		"env --ch /h/agentflow git push",
		"env --sp='" + push + "'",
		"env -a name " + push,
		"env --argv0 name " + push,
		`env -S 'git\_-C\_/h/agentflow\_push'`,
		"doas -a style " + push,
		"sudo -c class " + push,
		"sudo -h " + push,
		"exec -a git -C /h/agentflow push",
		"cd /h/agentflow && echo 'cancel aiw_1' | xargs agentflow ai",
		"cd /h/agentflow && echo 'ai cancel aiw_1' | xargs agentflow",
	} {
		if r := checker().Check(cmd); r == nil {
			t.Errorf("allowed: %s", cmd)
		}
	}
	for _, cmd := range []string{
		"bash run.sh -lc '" + push + "'",
		"bash -C -c 'git status'",
		"cd /h/agentflow && agentflow ai compare status",
		"cd /h/agentflow && agentflow ai compare status aic_1 --json",
		"cd /h/agentflow && agentflow ai harnesses export",
		"cd /h/agentflow && echo aiw_1 | xargs agentflow ai status",
	} {
		if r := checker().Check(cmd); r != nil {
			t.Errorf("refused: %s: %s", cmd, r.Message())
		}
	}
}

// nest wraps cmd in n levels of bash -c, quoting each level.
func nest(cmd string, n int) string {
	for range n {
		cmd = "bash -c '" + strings.ReplaceAll(cmd, "'", `'\''`) + "'"
	}
	return cmd
}

// A line the checker cannot read in bounded time is refused, not passed:
// too long, nested too deeply, or split by env -S too often. Checking such a
// line stays fast.
func TestRefusesUnparsableLines(t *testing.T) {
	for name, cmd := range map[string]string{
		"too long":      "echo " + strings.Repeat("x", MaxLine),
		"too many -S":   strings.Repeat("env -S env ", 20_000) + "git status",
		"nested shells": nest("git status", maxDepth+2),
		"five splits":   "env -S env -S env -S env -S env -S true",
	} {
		start := time.Now()
		r := checker().Check(cmd)
		if r == nil || r.Unparsed == "" || !strings.Contains(r.Message(), "cannot check") {
			t.Errorf("%s: %+v", name, r)
		}
		if d := time.Since(start); d > 2*time.Second*raceSlowdown {
			t.Errorf("%s: took %v", name, d)
		}
	}
	start := time.Now()
	SimpleCommands(strings.Repeat("env -S env ", 20_000))
	if d := time.Since(start); d > 2*time.Second*raceSlowdown {
		t.Errorf("SimpleCommands took %v", d)
	}
	for _, cmd := range []string{"env -S 'env -S true'", nest("git status", maxDepth)} {
		if r := checker().Check(cmd); r != nil {
			t.Errorf("refused %s: %v", cmd, r)
		}
	}
}

// SimpleCommands reports the reading before phase 11 too, where it sees
// another program.
func TestSimpleCommandsKeepTheOldReading(t *testing.T) {
	got := SimpleCommands("exec -a git -C /x push")
	if !slices.ContainsFunc(got, func(w []string) bool { return len(w) > 0 && w[0] == "git" }) {
		t.Errorf("no git command in %q", got)
	}
}
