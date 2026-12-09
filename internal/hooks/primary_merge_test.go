package hooks

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

// The template pre-commit hook lets a coordinator finish a merge in the
// primary checkout on an integration branch when policy.coordinator_merge is
// on, and keeps refusing main, master and every other commit (problem 3 of #348).
func TestTemplatePreCommitAllowsCoordinatorMerges(t *testing.T) {
	gitEnv(t)
	hooksDir, err := filepath.Abs("../../templates/repo/.githooks")
	if err != nil {
		t.Fatal(err)
	}
	gitPath, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	// Without an agentflow binary the hooks use their shell fallbacks.
	t.Setenv("XDG_CACHE_HOME", t.TempDir())
	t.Setenv("PATH", filepath.Dir(gitPath)+":/usr/bin:/bin")
	t.Setenv("AGENTFLOW_ALLOW_PRIMARY", "")
	t.Setenv("AGENTFLOW_SESSION_REPO", "")

	// conflicted returns a primary checkout on branch with a merge of feature
	// stopped on a conflict and resolved, ready to commit.
	conflicted := func(t *testing.T, branch, config string) string {
		t.Helper()
		dir := t.TempDir()
		runGit(t, dir, "init", "-q", "-b", branch)
		write := func(name, body string) {
			t.Helper()
			if err := os.MkdirAll(filepath.Dir(filepath.Join(dir, name)), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		if config != "" {
			write(".agentflow/config.yml", config)
		}
		write("a.txt", "base\n")
		runGit(t, dir, "add", "-A")
		runGit(t, dir, "commit", "-q", "-m", "chore: init")
		runGit(t, dir, "checkout", "-q", "-b", "feature")
		write("a.txt", "feature\n")
		runGit(t, dir, "commit", "-q", "-am", "feat: change a")
		runGit(t, dir, "checkout", "-q", branch)
		write("a.txt", "integration\n")
		runGit(t, dir, "commit", "-q", "-am", "fix: change a")
		runGit(t, dir, "config", "core.hooksPath", hooksDir)
		if out, err := exec.Command("git", "-C", dir, "merge", "--no-ff", "feature").CombinedOutput(); err == nil {
			t.Fatalf("expected a conflict: %s", out)
		}
		write("a.txt", "resolved\n")
		runGit(t, dir, "add", "a.txt")
		return dir
	}
	commit := func(dir string) error {
		out, err := exec.Command("git", "-C", dir, "commit", "--no-edit").CombinedOutput()
		if err != nil {
			t.Logf("%s", out)
		}
		return err
	}
	on := "policy:\n  coordinator_merge: true\n"
	flow := "policy: {protected_branches: [main, develop], coordinator_merge: true}\n"
	off := "policy:\n  # coordinator_merge: true\n"
	for _, tc := range []struct {
		branch, config string
		ok             bool
	}{
		{"develop", on, true},
		{"develop", flow, true},
		{"release/2.0", on, true},
		{"main", on, false},
		{"master", on, false},
		{"develop", off, false},
		{"develop", "", false},
	} {
		if err := commit(conflicted(t, tc.branch, tc.config)); (err == nil) != tc.ok {
			t.Errorf("merge commit on %s with %q: err %v, want ok=%v", tc.branch, tc.config, err, tc.ok)
		}
	}
	// An ordinary commit in the primary checkout stays refused under coordinator_merge.
	dir := t.TempDir()
	runGit(t, dir, "init", "-q", "-b", "develop")
	if err := os.MkdirAll(filepath.Join(dir, ".agentflow"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, ".agentflow", "config.yml"), []byte(on), 0o644); err != nil {
		t.Fatal(err)
	}
	runGit(t, dir, "add", "-A")
	runGit(t, dir, "commit", "-q", "-m", "chore: init")
	runGit(t, dir, "config", "core.hooksPath", hooksDir)
	if err := exec.Command("git", "-C", dir, "commit", "--allow-empty", "-m", "chore: direct").Run(); err == nil {
		t.Fatal("an ordinary commit in the primary checkout was allowed")
	}
}
