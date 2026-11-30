package boundary

import (
	"strings"
	"testing"
	"time"
)

// fill repeats unit up to just under MaxLine, then adds tail.
func fill(unit, tail string) string {
	return strings.Repeat(unit, (MaxLine-len(tail))/len(unit)) + tail
}

// worstLines are lines whose reading used to cost more than linear time:
// each copies or rescans what came before when read naively.
func worstLines() map[string]string {
	big := strings.Repeat("a", 100<<10)
	return map[string]string{
		"env -C":         fill("env -Cx ", "git push"),
		"env --c":        fill("env --c x ", "git push"),
		"sudo -D":        fill("sudo -D x ", "git push"),
		"env -C each":    fill("env -Cx true; ", "git push"),
		"cd":             fill("cd x; ", "git push"),
		"pushd":          fill("pushd x; ", "git push"),
		"git -C":         "git " + fill("-C x ", "push"),
		"cd $A":          "export A=" + big + "; cd " + strings.Repeat("$A", (MaxLine-len(big)-20)/2),
		"git -C $A":      "export A=" + big + "; git " + strings.Repeat("-C $A ", (MaxLine-len(big)-20)/6) + "push",
		"exports, forks": strings.Repeat("export a=1; ", MaxLine/24) + strings.Repeat("bash -c x; ", MaxLine/22),
		"env -S":         fill("env -S env ", "git push"),
		"open $(":        fill("$(", ""),
		"closed $()":     fill("$(true) ", ""),
		"gh api":         fill("$a api ", "x"),
		"gh -R":          fill("$a -R ", "x"),
		"gh words":       fill("gh ", "api repos/o/r/pulls/1/merge -X PUT"),
		"many folders":   fill("git -C /x$RANDOM push; ", ""),
		"exec -a shells": nest("exec -a x "+strings.Repeat("git status; ", MaxLine/64), 4),
		"too long":       strings.Repeat("true; ", MaxLine/6+1),
	}
}

// Every worst line is read quickly, by Check, by Read and by RunsGHMerge,
// and one that goes past a limit is refused.
func TestWorstLinesStayLinear(t *testing.T) {
	lines := worstLines()
	for name, cmd := range lines {
		start := time.Now()
		_ = checker().Check(cmd)
		Read(cmd)
		RunsGHMerge(cmd)
		if d := time.Since(start); d > 2*time.Second*raceSlowdown {
			t.Errorf("%s: took %v", name, d)
		}
	}
	for _, name := range []string{"env -C", "env --c", "sudo -D", "cd", "pushd", "git -C", "cd $A", "git -C $A", "env -S", "open $(", "too long"} {
		if r := checker().Check(lines[name]); r == nil || r.Unparsed == "" {
			t.Errorf("%s: not refused as unparsable: %+v", name, r)
		}
	}
	for _, name := range []string{"env -C", "env --c", "sudo -D", "env -S", "open $(", "too long"} {
		if Read(lines[name]).Unparsed == "" {
			t.Errorf("%s: Read did not report the limit", name)
		}
	}
}

// Command substitutions may nest to maxSubDepth, separately from shells.
func TestSubstitutionsNestEightDeep(t *testing.T) {
	sub := func(n int) string {
		s := "."
		for range n {
			s = "$(dirname " + s + ")"
		}
		return "cd " + s + " && git status"
	}
	if r := checker().Check(sub(maxSubDepth)); r != nil {
		t.Errorf("refused %d nested substitutions: %s", maxSubDepth, r.Message())
	}
	if c := Read(sub(maxSubDepth)); c.Unparsed != "" {
		t.Errorf("Read refused %d nested substitutions: %s", maxSubDepth, c.Unparsed)
	}
	if r := checker().Check(sub(maxSubDepth + 1)); r == nil || r.Unparsed == "" {
		t.Errorf("allowed %d nested substitutions", maxSubDepth+1)
	}
}

// A few folder changes in one command, or many short ones across a line,
// are still read.
func TestOrdinaryFolderChangesPass(t *testing.T) {
	for _, cmd := range []string{
		"env -C a -C b -C c git status",
		strings.Repeat("cd a; cd ..; ", 100) + "git status",
		"cd /h/agent-commander && git -C sub -C .. status",
	} {
		if r := checker().Check(cmd); r != nil {
			t.Errorf("refused %q: %s", cmd[:min(len(cmd), 60)], r.Message())
		}
	}
}

// RunsGHMerge reads every suffix the way gh would.
func TestRunsGHMergeSuffixes(t *testing.T) {
	const pulls = "repos/o/r/pulls/1/merge"
	for cmd, want := range map[string]bool{
		"gh pr " + "merge 1":                         true,
		"gh -R o/r pr " + "merge 1":                  true,
		"gh --repo o/r pr view 1":                    false,
		"$GH pr " + "merge 1":                        true,
		"echo gh pr " + "merge":                      true,
		"gh api " + pulls:                            false,
		"gh api -X PUT " + pulls:                     true,
		"gh api --method=put " + pulls:               true,
		"gh api -XGET " + pulls:                      false,
		"gh api -X PUT -X GET " + pulls:              false,
		"gh api -X GET -X '' -f a=b " + pulls:        true,
		"gh api -f a=b " + pulls:                     true,
		"gh api graphql -f query='mergePullRequest'": true,
		"gh pr view 1 && gh api user":                false,
	} {
		if got := RunsGHMerge(cmd); got != want {
			t.Errorf("%s: %v, want %v", cmd, got, want)
		}
	}
}
